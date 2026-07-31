# Data & Control Flow

This document traces how data moves through `rag-doc-toolkit` end-to-end: model bootstrap,
note ingestion, question answering, in-memory state, error propagation, and the two
external (model-download) data flows. It complements `docs/ARCHITECTURE.md`, which
describes the static module structure; this document describes what happens *at runtime*.

Every "request" in this app is a synchronous, in-browser function call chain — there is no
network hop between UI and pipeline. The only real network I/O in the whole system is the
one-time download of ML model weights (Section 6).

---

## 1. Request / event lifecycle

There are three distinct "event" types in this app, each traced below:

1. **App bootstrap / model load** — runs once per tab load.
2. **Note ingestion** (paste or file upload) — runs once per document added.
3. **Question answering** — the primary "request" lifecycle, runs once per question asked.

### 1.1 App bootstrap / model load

Entry point: `src/main.tsx` → `createRoot(...).render(<App />)`.

1. `src/App.tsx:43-53` — a `useEffect` with an empty dependency array fires once on mount.
   A `loadStarted` ref guards against React `StrictMode`'s double-invoke of effects in
   development.
2. `await loadEmbeddingModel(onProgress)` (`src/lib/embeddings.ts:10`) — downloads and
   initializes the Transformers.js `feature-extraction` pipeline for
   `Xenova/all-MiniLM-L6-v2`. Progress callbacks update `embeddingProgress` state; on
   promise resolution, `embeddingDone` flips to `true`.
3. `await loadGenerationModel(onProgress)` (`src/lib/llm.ts:19`) — downloads and
   initializes the WebLLM `MLCEngine` for `Llama-3.2-1B-Instruct-q4f16_1-MLC` over WebGPU.
   Same progress/done pattern, driving `generationProgress`/`generationDone`.
4. `ModelLoader` (`src/components/ModelLoader.tsx`) renders both progress lines reactively
   from this state; `App.tsx` derives `modelsReady = embeddingDone && generationDone`,
   which gates whether `QueryInput` is enabled at all.

Both loaders are idempotent module-singletons (`embedder`/`engine` + memoized
`loadPromise` in each `lib` module), so calling them again is a cheap no-op — relevant
because `NotesInput`'s `disabled` prop is keyed only on `embeddingDone`, not
`generationDone`, so a user can start pasting notes before the (much larger, ~900 MB)
generation model finishes downloading.

```mermaid
sequenceDiagram
    participant Main as main.tsx
    participant App as App.tsx
    participant Emb as embeddings.ts
    participant LLM as llm.ts
    participant HF as Hugging Face hub
    participant MLC as MLC/WebLLM CDN
    participant UI as ModelLoader

    Main->>App: mount <App/>
    App->>App: useEffect (loadStarted guard)
    App->>Emb: loadEmbeddingModel(onProgress)
    Emb->>HF: fetch model shards (~23MB)
    HF-->>Emb: progress events
    Emb-->>App: onProgress(pct)
    App-->>UI: setEmbeddingProgress(pct)
    HF-->>Emb: download complete
    Emb-->>App: promise resolves
    App-->>UI: setEmbeddingDone(true)
    App->>LLM: loadGenerationModel(onProgress)
    LLM->>MLC: fetch model shards (~900MB)
    MLC-->>LLM: progress events
    LLM-->>App: onProgress(pct)
    App-->>UI: setGenerationProgress(pct)
    MLC-->>LLM: download complete
    LLM-->>App: promise resolves
    App-->>UI: setGenerationDone(true)
```

### 1.2 Note ingestion (paste or upload)

Entry points: `NotesInput`'s "process notes" button (`handleProcessClick`) or file picker
(`handleFileChange`), both in `src/components/NotesInput.tsx`.

1. **Paste path**: `NotesInput.handleProcessClick` reads local `text` state, calls
   `onProcessPaste(text)` prop, clears the textarea.
   `App.handleProcessPaste` (`src/App.tsx:85-89`) increments a `pasteCount` ref to build a
   label (`'pasted note'`, `'pasted note 2'`, ...) and calls `addDocument(text, label)`.
2. **Upload path**: `NotesInput.handleFileChange` (`src/components/NotesInput.tsx:44-52`)
   reads every selected `File` via the browser File API (`file.text()`) **in parallel**
   (`Promise.all`), building `{name, text}[]`, then calls `onUploadFiles(files)`.
   `App.handleUploadFiles` (`src/App.tsx:96-100`) then awaits `addDocument(file.text,
   file.name)` for each file **sequentially** (a plain `for...of`, not `Promise.all`), so
   multi-file uploads embed and store one file at a time in order even though the initial
   file *reads* happened in parallel. Only `.txt` and `.md` files are offered by the file
   input's `accept` attribute (not enforced at read time).
3. **Shared `addDocument`** (`src/App.tsx:70-77`):
   a. Generates a `noteId` via `crypto.randomUUID()`.
   b. `chunkText(rawText, noteId, label)` (`src/lib/chunking.ts:157`) — pure, synchronous.
      Splits on blank-line paragraphs, packs paragraphs/sentences up to 220 words per
      chunk with a 20-word trailing overlap prefix carried into the next chunk, and merges
      a trailing chunk under 5 words into its predecessor. Returns `Chunk[]` with
      `startOffset`/`endOffset` but no `embedding`.
   c. `embedChunks(chunks)` (`src/lib/embeddings.ts:37`) — awaits `embedText` for each
      chunk sequentially, attaching a normalized `Float32Array` embedding to each.
   d. `addChunks(embedded)` (`src/lib/vectorStore.ts:22`) — appends the embedded chunks to
      the module-level in-memory `store` array (skipping any without an embedding).
   e. `setDocuments(prev => [...prev, {id, label, chunkCount}])` — updates the `documents`
      list rendered by `NotesInput`.

```mermaid
sequenceDiagram
    participant NI as NotesInput
    participant App as App.tsx
    participant Chunk as chunking.ts
    participant Emb as embeddings.ts
    participant VS as vectorStore.ts

    NI->>App: onProcessPaste(text) / onUploadFiles(files)
    App->>App: addDocument(rawText, label)
    App->>Chunk: chunkText(rawText, noteId, label)
    Chunk-->>App: Chunk[] (no embedding)
    App->>Emb: embedChunks(chunks)
    loop each chunk
        Emb->>Emb: embedText(chunk.text)
    end
    Emb-->>App: Chunk[] (with embedding)
    App->>VS: addChunks(embedded)
    VS-->>App: (void, store mutated)
    App-->>NI: setDocuments([...prev, summary])
```

### 1.3 Question answering (primary request lifecycle)

Entry point: `QueryInput.submit` (`src/components/QueryInput.tsx:27-32`) on Enter keypress,
calling `onSubmit(trimmedQuestion)`. This is the app's core "request/response" flow.

1. `App.handleAskQuestion` (`src/App.tsx:110-150`) is invoked with the raw question text.
2. `embedText(questionText)` (`src/lib/embeddings.ts:28`) — embeds the question with the
   *same* model/normalization used for chunks, so cosine similarity is meaningful.
3. A `Question` object is constructed (`id`, `text`, `embedding`, `timestamp`).
4. A placeholder `Answer` with `status: 'streaming'` and empty `text` is appended to
   `turns` state immediately — this is what makes the UI show the question and a blinking
   cursor before any model output exists.
5. `search(embedding)` (`src/lib/vectorStore.ts:35-40`) — linear scan over the in-memory
   `store`, computing dot-product similarity (equivalent to cosine similarity because
   embeddings are pre-normalized) against every stored chunk, returning the top-4
   (`DEFAULT_K`) `ScoredChunk[]` sorted descending by score.
6. `generateAnswer(questionText, retrieved, onToken)` (`src/lib/llm.ts:79-112`):
   a. **Relevance gate**: if `retrieved` is empty or `retrieved[0].score <
      RELEVANCE_THRESHOLD` (0.15, defined at `src/lib/llm.ts:13`), returns `{status:
      'no-match', text: '', sourceChunkIds: []}` immediately — the language model is
      **never invoked**. This is the "Honest Retrieval" behavior described in
      `docs/ARCHITECTURE.md` §1.
   b. Otherwise, `buildPrompt` (`src/lib/llm.ts:41-51`) assembles a numbered-context
      prompt from the retrieved
      chunks and the question, and `engine.chat.completions.create({..., stream: true})`
      is called against the WebLLM engine.
   c. Each streamed delta is appended to a running `text` accumulator and passed to
      `onToken(text)`, which `App.tsx` uses to patch the in-flight turn's `answer.text` on
      every token (`setTurns` with a `prev.map` keyed by `question.id`).
   d. On stream completion, returns `{status: 'answered', text, sourceChunkIds}` where
      `sourceChunkIds` is the list of retrieved chunk ids (order preserved).
7. `getChunks(result.sourceChunkIds)` (`src/lib/vectorStore.ts:48`) — resolves ids back to
   full `Chunk` objects (for rendering source text/labels), preserving order, silently
   dropping any id no longer present in the store.
8. A final `setTurns` update replaces the placeholder answer's `status`/`text`/
   `sourceChunkIds` and attaches the resolved `sourceChunks`.
9. `ChatPanel` → `ChatMessage` renders the turn; `ChatMessage` shows a "no relevant notes
   found for that question" message when `status === 'no-match'`, or the answer text (with
   a blinking cursor while `status === 'streaming'`) and a `SourceList` when
   `status === 'answered'`.

```mermaid
sequenceDiagram
    participant QI as QueryInput
    participant App as App.tsx
    participant Emb as embeddings.ts
    participant VS as vectorStore.ts
    participant LLM as llm.ts
    participant CP as ChatPanel/ChatMessage

    QI->>App: onSubmit(questionText)
    App->>Emb: embedText(questionText)
    Emb-->>App: Float32Array embedding
    App->>App: build Question + placeholder Answer(streaming)
    App-->>CP: setTurns([...prev, newTurn])
    App->>VS: search(embedding, k=4)
    VS-->>App: ScoredChunk[] (top-4)
    App->>LLM: generateAnswer(question, retrieved, onToken)
    alt top score < RELEVANCE_THRESHOLD
        LLM-->>App: {status:'no-match', text:'', sourceChunkIds:[]}
    else top score >= RELEVANCE_THRESHOLD
        LLM->>LLM: buildPrompt(question, retrieved)
        LLM->>LLM: engine.chat.completions.create(stream:true)
        loop each streamed token delta
            LLM-->>App: onToken(partialText)
            App-->>CP: setTurns (patch answer.text)
        end
        LLM-->>App: {status:'answered', text, sourceChunkIds}
    end
    App->>VS: getChunks(sourceChunkIds)
    VS-->>App: Chunk[] (resolved sources)
    App-->>CP: setTurns (final answer + sourceChunks)
    CP-->>CP: render question, answer, SourceList
```

---

## 2. Data models

All models are defined in `src/types.ts`, the single shared contract module. There is no
runtime validation layer (no Zod/io-ts) — these are compile-time-only TypeScript
interfaces; nothing in the app validates that, e.g., a `Chunk.embedding` has the expected
dimensionality.

### `DocumentSummary` (`src/types.ts:8-12`)

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | `crypto.randomUUID()`, generated in `App.addDocument`; matches the `noteId` of the `Chunk`s produced from it |
| `label` | `string` | Display name — `'pasted note'`/`'pasted note N'` for paste, or the file name for uploads |
| `chunkCount` | `number` | Count of embedded chunks produced from this document |

Produced by `App.addDocument` after chunking + embedding complete; consumed by
`NotesInput` to render the ingested-documents list. Never mutated after creation; not
linked to `Chunk` by explicit id lookup in the UI (chunks are tracked in the vector store,
not attached to `DocumentSummary`), only by the shared `noteId`/`id` value.

### `Chunk` (`src/types.ts:25-33`)

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | `crypto.randomUUID()`, assigned in `chunkText`'s `flush()` |
| `noteId` | `string` | Foreign key back to the owning `DocumentSummary.id` |
| `sourceLabel` | `string` | Copy of the owning document's `label`, denormalized for display in `SourceList` without a join |
| `text` | `string` | Chunk text, possibly prefixed with an overlap fragment from the previous chunk |
| `embedding` | `Float32Array \| undefined` | Absent immediately after `chunkText`; populated by `embedChunks`. `vectorStore.addChunks` silently drops any chunk still missing this field |
| `startOffset` / `endOffset` | `number` | Character offsets into the original raw note text. **Known caveat** (see `docs/ARCHITECTURE.md` §8): for chunks carrying an overlap prefix, `text.length !== endOffset - startOffset`, since the prefix isn't reflected in the offsets |

This is the atomic unit threaded through the entire pipeline: chunking → embedding →
storage → retrieval → display. It is the only model that changes shape mid-lifecycle (the
`embedding` field is added in a separate step after creation).

### `Question` (`src/types.ts:43-48`)

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | `crypto.randomUUID()`, generated in `App.handleAskQuestion` |
| `text` | `string` | Trimmed question text from `QueryInput` |
| `embedding` | `Float32Array` | From `embedText(questionText)`, same normalization as chunk embeddings |
| `timestamp` | `number` | `Date.now()` at question construction; not currently displayed anywhere |

### `AnswerStatus` (`src/types.ts:56`) / `Answer` (`src/types.ts:67-73`)

`AnswerStatus = 'streaming' | 'answered' | 'no-match'` — a three-state lifecycle (see
Section 3 for the state machine).

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | `crypto.randomUUID()` |
| `questionId` | `string` | Foreign key to `Question.id`; used as the `setTurns` update key during streaming |
| `status` | `AnswerStatus` | `'streaming'` at creation → `'answered'` or `'no-match'` at resolution |
| `text` | `string` | Empty at creation, appended to on every streamed token, replaced with final text at resolution |
| `sourceChunkIds` | `string[]` | Empty until resolution; populated from `retrieved.map(r => r.chunk.id)` for `'answered'`, stays empty for `'no-match'` |

### `ScoredChunk` (`src/types.ts:81-84`)

`{ chunk: Chunk; score: number }` — the return element shape of `vectorStore.search`.
`score` is a cosine similarity in `[-1, 1]` (in practice `[0, 1]`-ish for this embedding
model), computed as a raw dot product since embeddings are pre-normalized. Not persisted
anywhere; it's a transient value used only to decide relevance and ranking within a single
`handleAskQuestion` call.

### `Turn` (`src/App.tsx:20-24`, app-local, not exported from `types.ts`)

`{ question: Question; answer: Answer; sourceChunks: Chunk[] }` — the UI-facing
aggregation of one Q&A exchange, held in `App`'s `turns` array. `sourceChunks` is the
*resolved* form of `answer.sourceChunkIds` (full `Chunk` objects, not just ids), populated
only once the answer is resolved.

```mermaid
erDiagram
    DOCUMENT_SUMMARY ||--o{ CHUNK : "produces (via noteId)"
    CHUNK ||--o| CHUNK_EMBEDDING : "gains embedding after embedChunks"
    QUESTION ||--|| ANSWER : "answered by (questionId)"
    ANSWER ||--o{ CHUNK : "cites (sourceChunkIds)"
    QUESTION ||--|| SCORED_CHUNK : "ranks via search()"
    SCORED_CHUNK }o--|| CHUNK : "wraps"
    TURN ||--|| QUESTION : "contains"
    TURN ||--|| ANSWER : "contains"
    TURN ||--o{ CHUNK : "resolved sourceChunks"

    DOCUMENT_SUMMARY {
        string id PK
        string label
        number chunkCount
    }
    CHUNK {
        string id PK
        string noteId FK
        string sourceLabel
        string text
        Float32Array embedding "optional"
        number startOffset
        number endOffset
    }
    QUESTION {
        string id PK
        string text
        Float32Array embedding
        number timestamp
    }
    ANSWER {
        string id PK
        string questionId FK
        string status "streaming|answered|no-match"
        string text
        string_array sourceChunkIds
    }
    SCORED_CHUNK {
        number score
    }
```

---

## 3. State management

There is no database, no cache layer, no cookies/sessions, and no filesystem persistence
anywhere in this application — a direct, deliberate consequence of the "zero-backend,
session-ephemeral" constitution principles documented in `docs/ARCHITECTURE.md` §1.

### In-memory module state — `src/lib/vectorStore.ts`

- `store: Chunk[]` (`vectorStore.ts:5`) — a single module-level mutable array, the sole
  "database" in the system. Lives for the lifetime of the browser tab; reset only by
  `clear()` (exported but not currently called from any UI path — there is no "clear
  session" button) or a full page reload.
- No indexing beyond linear array scan; `search()` is `O(n)` per query where `n` is total
  chunks across all ingested documents. No eviction, no size cap, no TTL.

### In-memory module state — `src/lib/embeddings.ts` and `src/lib/llm.ts`

- `embedder: FeatureExtractionPipeline | null` and `engine: MLCEngine | null` — singleton
  ML runtime handles, lazily initialized once per tab and reused for every subsequent
  `embedText`/`generateAnswer` call.
- `loadPromise: Promise<void> | null` in each module — memoizes in-flight loads so
  concurrent/duplicate `loadEmbeddingModel()`/`loadGenerationModel()` calls share one
  underlying download rather than triggering parallel redundant fetches.

### React component state — `src/App.tsx`

The root component is the application's state container (no Redux/Zustand/Context store):

| State | Type | Purpose |
|---|---|---|
| `embeddingProgress`, `embeddingDone` | `number`, `boolean` | Drives `ModelLoader`'s embedding-model progress line |
| `generationProgress`, `generationDone` | `number`, `boolean` | Drives `ModelLoader`'s generation-model progress line |
| `documents` | `DocumentSummary[]` | Ingested-document list, rendered by `NotesInput` |
| `turns` | `Turn[]` | Full chat history for the session |
| `pasteCount` (ref) | `number` | Not React state (doesn't trigger re-render); counts paste-note submissions to label them |
| `loadStarted` (ref) | `boolean` | Guards the bootstrap effect against double-invocation under `StrictMode` |

Local component state additionally lives in `NotesInput` (`text` textarea value) and
`QueryInput` (`value` input text) and `SourceList` (`expanded` boolean) — all ephemeral,
reset on unmount, never lifted or persisted.

### Browser cache state (not app-managed)

Model weight downloads are cached by the Cache API under the hood of Transformers.js and
WebLLM respectively (see `docs/ARCHITECTURE.md` §1, §7) — this caching is entirely
internal to those libraries; the app code neither reads nor writes the Cache API directly,
and has no visibility into or control over cache invalidation/TTL.

### Session/cookie state

None. No cookies, no `localStorage`/`sessionStorage` usage anywhere in `src/`. Closing or
reloading the tab discards `documents`, `turns`, and the entire vector store — there is no
"resume session" capability, by design (Principle III, "Session-Ephemeral Notes").

### File system state

None persisted. `NotesInput.handleFileChange` reads uploaded files via the in-browser
`File.text()` API into memory only; the original `File` objects and their contents are
never written back to disk, and the file `<input>` is reset (`e.target.value = ''`)
immediately after reading so the same file can be re-selected later if desired.

```mermaid
stateDiagram-v2
    [*] --> Empty : app mount, store = []
    Empty --> Ingesting : addDocument() called
    Ingesting --> HasDocuments : addChunks() appends to store
    HasDocuments --> Ingesting : another addDocument() call
    HasDocuments --> HasDocuments : search()/getChunks() (read-only)
    HasDocuments --> Empty : clear() [not wired to any UI action]
    HasDocuments --> [*] : tab closed/reloaded (store discarded)
    Empty --> [*] : tab closed/reloaded
```

---

## 4. Async and background flows

There are no queue consumers, cron jobs, or server-side background workers in this
application (no server exists at all). All asynchronous work is client-side, kicked off by
either mount-time effects or direct UI event handlers.

### 4.1 Sequential model bootstrap (mount-time)

- **Trigger**: `App` component mounts (`useEffect` in `src/App.tsx:43-53`).
- **What it does**: awaits `loadEmbeddingModel()` then `loadGenerationModel()`, strictly
  sequentially (generation load does not start until embedding load resolves), even
  though the two are independent and could in principle load in parallel.
- **Dependencies/ordering**: `embedText`/`embedChunks` will throw if called before
  `loadEmbeddingModel()` resolves; `generateAnswer` will throw if called before
  `loadGenerationModel()` resolves. Because `NotesInput` is only enabled once
  `embeddingDone` is true, and `QueryInput` is only enabled once *both* are done
  (`modelsReady`), the UI's own disabled-state gating is the actual mechanism preventing
  out-of-order calls in normal use — the throws in `embeddings.ts`/`llm.ts` are a defensive
  backstop, not something the happy path relies on.
- **Error handling/retry**: **none**. If either `await` rejects, the `async` IIFE inside
  the effect throws unhandled; there is no `try/catch`, no retry, and no error state
  surfaced to the UI (see Section 5 and `docs/ARCHITECTURE.md` §8, "Model-load failure
  handling"). The `ModelLoader` UI simply appears to hang at its last-known percentage.
- **Result surfacing**: purely through `embeddingDone`/`generationDone` boolean flips
  driving conditional rendering and `disabled` props elsewhere in the tree.

### 4.2 Sequential chunk embedding (per document ingested)

- **Trigger**: `App.addDocument` (`src/App.tsx:70-77`), called from either paste or upload
  handlers.
- **What it does**: `embedChunks` (`src/lib/embeddings.ts:37-44`) awaits `embedText` for
  each chunk **one at a time in a `for` loop**, not in parallel — a deliberate simplicity
  tradeoff (per `docs/ARCHITECTURE.md`'s "Simplicity & Learning Over Robustness"
  principle) rather than a performance-optimized batch call.
- **Dependencies/ordering**: requires `loadEmbeddingModel()` to have already resolved
  (enforced by the `NotesInput` `disabled` prop, not by an explicit check inside
  `addDocument`).
- **Error handling/retry**: none explicit. If a single `embedText` call throws (e.g. model
  not loaded, or an internal Transformers.js failure), the whole `embedChunks` promise
  rejects, `addDocument` rejects, and the caller (`handleProcessPaste`/
  `handleUploadFiles`) has no `try/catch` either — the failure propagates as an unhandled
  rejection and no document is added to `documents` state (the `setDocuments` call after
  it never runs).
- **Result surfacing**: on success, `setDocuments` appends a new `DocumentSummary`;
  `vectorStore.addChunks` mutates the shared `store` as a side effect visible to all
  future `search()` calls.

### 4.3 Multi-file upload loop

- **Trigger**: user selects multiple files in `NotesInput`'s file picker.
- **What it does**: `App.handleUploadFiles` (`src/App.tsx:96-100`) awaits `addDocument` for
  each file **sequentially**, so files are chunked+embedded+stored one at a time, in
  selection order, rather than concurrently.
- **Dependencies/ordering**: each file's ingestion is independent in principle, but the
  sequential `for...of` means a slow or failing file blocks/aborts subsequent ones (an
  uncaught rejection from any file's `addDocument` call stops the loop — files after the
  failing one are never processed).
- **Error handling/retry**: none — same unhandled-rejection behavior as 4.2.
- **Result surfacing**: each successful file appends one `DocumentSummary` to `documents`
  as it completes, so the UI updates incrementally (not all-at-once) during a multi-file
  upload.

### 4.4 Streaming answer generation

- **Trigger**: `App.handleAskQuestion`, after the relevance gate in `generateAnswer` is
  crossed (Section 1.3).
- **What it does**: iterates `for await (const chunk of stream)` over the WebLLM chat
  completion stream, accumulating `text` and invoking `onToken(text)` on every non-empty
  delta.
- **Dependencies/ordering**: strictly depends on `search()` having already completed (the
  retrieved chunks are the prompt's context) and on `loadGenerationModel()` having
  resolved.
- **Error handling/retry**: none. A stream error/rejection propagates out of
  `generateAnswer` and out of `handleAskQuestion` unhandled; the placeholder `'streaming'`
  turn already appended to `turns` state is never resolved to `'answered'`/`'no-match'` in
  that case, so the UI would be left showing a permanently blinking cursor with no
  completed answer and no error message.
- **Result surfacing**: incremental, via the `onToken` callback driving `setTurns` on every
  token (see the "Known complexity areas" note in `docs/ARCHITECTURE.md` §8 about this
  being an `O(turns × tokens)` pattern), then a final `setTurns` with the fully resolved
  `Answer` and `sourceChunks`.

```mermaid
sequenceDiagram
    participant App as App.tsx
    participant LLM as llm.ts
    participant Engine as WebLLM engine

    App->>LLM: generateAnswer(question, retrieved, onToken)
    LLM->>Engine: chat.completions.create(stream:true)
    Engine-->>LLM: async iterable stream
    loop for await chunk of stream
        Engine-->>LLM: {choices:[{delta:{content}}]}
        LLM->>LLM: text += delta
        LLM-->>App: onToken(text)
        App->>App: setTurns (patch streaming answer.text)
    end
    Engine-->>LLM: stream ends
    LLM-->>App: {status:'answered', text, sourceChunkIds}
```

---

## 5. Error and exception flows

This is a personal, single-user tool with an explicit "Simplicity & Learning Over
Robustness" principle (see `docs/ARCHITECTURE.md` §1, §8), so error handling is
intentionally minimal — there is no centralized error boundary, no global error handler,
and no user-facing error UI anywhere in the app.

### How errors are created

Only two explicit, hand-written error throws exist in the codebase, both plain
`new Error(...)` (no custom error classes/hierarchy, no error codes):

- `src/lib/embeddings.ts:30` — `embedText()` throws
  `Error('Embedding model not loaded — call loadEmbeddingModel() first.')` if called
  before `loadEmbeddingModel()` has resolved.
- `src/lib/llm.ts:90` — `generateAnswer()` throws
  `Error('Generation model not loaded — call loadGenerationModel() first.')` if the
  relevance gate is crossed (top score `>= RELEVANCE_THRESHOLD`) but no model has been
  loaded yet. This is exercised directly by `tests/unit/llm.test.ts`'s third test case.

All other possible failures — model download failures (network, CORS, unsupported
browser/no WebGPU), WebLLM stream errors, malformed file reads — are **implicit**: they
surface as whatever error/rejection the underlying library (`@huggingface/transformers`,
`@mlc-ai/web-llm`, the browser `File` API) happens to produce, uncaught and unwrapped.

### How errors propagate

There is exactly **one `try/catch` block in the entire `src/` tree: none.** No file under
`src/` contains a `try`/`catch`/`.catch(`. Every `async` function chain — bootstrap effect,
`addDocument`, `handleAskQuestion`, streaming loop — propagates rejections upward as
unhandled promise rejections, which:

- In the bootstrap effect: leaves `embeddingDone`/`generationDone` permanently `false`,
  visually stalling `ModelLoader` at its last progress percentage.
- In `addDocument` (paste/upload): leaves `documents` state unchanged (no partial
  document is added) and, for multi-file uploads, aborts remaining files in the loop.
- In `handleAskQuestion`: leaves the just-appended `'streaming'` placeholder turn
  permanently in that state — the blinking cursor never resolves, and no
  `'answered'`/`'no-match'` status is ever set for that turn.

### Where errors are caught

Nowhere in application code. In practice, the browser's own unhandled-rejection reporting
(devtools console) is the only place these surface — there is no `window.onunhandledrejection`
handler, no logging service, no Sentry/error-tracking integration (confirmed in
`docs/ARCHITECTURE.md` §7 — "no analytics, no error-tracking service").

### What is returned to the caller / what is logged vs. surfaced

- **Returned to caller**: nothing structured — a rejected promise, full stop. No error
  object is ever transformed into a user-facing message.
- **Logged**: nothing explicit; only whatever the browser's default unhandled-rejection
  console output shows.
- **Surfaced to the user**: nothing. This is the single largest reliability gap flagged in
  `docs/ARCHITECTURE.md` §8 ("Model-load failure handling") — a deliberate, acknowledged
  simplification for a personal tool rather than an oversight.

The one *intentional*, non-exceptional "error-like" path in the system is the relevance
gate in `generateAnswer` — a low similarity score is not a failure, it's handled data:
`status: 'no-match'` flows normally through `Answer`/`Turn` state and is rendered as an
explicit "no relevant notes found for that question" message by `ChatMessage`
(`src/components/ChatMessage.tsx:34-35`), never as a thrown exception.

```mermaid
flowchart TD
    A["Async call in App.tsx\n(bootstrap effect / addDocument / handleAskQuestion)"] --> B{"Promise rejects?"}
    B -- "No" --> C["Normal state update\n(setEmbeddingDone / setDocuments / setTurns)"]
    B -- "Yes" --> D["No try/catch anywhere in src/\nrejection propagates unhandled"]
    D --> E["Browser default:\nunhandled promise rejection\nlogged to devtools console only"]
    E --> F["React state left in last-known state:\n- ModelLoader stuck at last % (bootstrap)\n- documents unchanged (ingestion)\n- turn stuck 'streaming' forever (Q&A)"]
    F --> G["No user-facing error message\nNo retry affordance\nNo error boundary"]

    H["generateAnswer(): retrieved[0].score < RELEVANCE_THRESHOLD"] --> I["Not an error --\nreturns status:'no-match' normally"]
    I --> J["Rendered as explicit\n'no relevant notes found' message\nin ChatMessage"]
```

---

## 6. External data flows

Both external integrations are one-directional, unauthenticated, anonymous static-asset
downloads used only to bootstrap the two in-browser ML runtimes. **No user data (note
text, questions, embeddings, answers) ever leaves the browser** — this is a hard,
constitutionally-mandated property (`docs/ARCHITECTURE.md` §1, §7), not an incidental
observation; there is no HTTP client, `fetch` call, or API wrapper anywhere in `src/` other
than what `@huggingface/transformers` and `@mlc-ai/web-llm` perform internally to fetch
model weight shards.

### Hugging Face model hub (via Transformers.js)

- **Outbound**: anonymous `GET` requests for `Xenova/all-MiniLM-L6-v2` ONNX model shard
  files (~23 MB total). Triggered once per tab session (memoized) by
  `loadEmbeddingModel()` in `src/lib/embeddings.ts:10-25`. No request body, no auth
  headers, no user data of any kind in the request.
- **Inbound**: binary model weight shards + progress events (`{status, progress}`) surfaced
  via the `progress_callback` option, mapped to `onProgress(pct)`.
- **Failure handling**: none explicit — see Section 5. A failed/slow download simply never
  resolves `loadPromise`, and `App.tsx` has no timeout, retry, or fallback UI for this
  case.
- **Rate limiting / throttling**: none implemented or needed — a single anonymous download
  per session, no polling, no repeated calls.

### MLC/WebLLM model distribution (via WebLLM)

- **Outbound**: anonymous `GET` requests for `Llama-3.2-1B-Instruct-q4f16_1-MLC` quantized
  model shard files (~900 MB total). Triggered once per tab session by
  `loadGenerationModel()` in `src/lib/llm.ts:19-30`, sequenced *after* the embedding model
  load completes (Section 4.1). No auth, no request body.
- **Inbound**: binary model weight shards, compiled locally for WebGPU execution, plus
  progress reports (`report.progress`) mapped to `onProgress(pct)`. After load, prompt
  text (question + retrieved chunk context, built by `buildPrompt` in `src/lib/llm.ts:41-51`)
  is handed to the local `engine.chat.completions.create({stream: true})` call — this is
  an in-process call into the WebGPU-backed engine object, **not a network request**; no
  prompt content is transmitted anywhere off-device.
- **Failure handling**: none explicit. Requires a WebGPU-capable browser; if unsupported,
  `CreateMLCEngine` is expected to reject with no `try/catch` around it, surfacing as an
  unhandled rejection / permanently-stalled progress bar (same pattern as Section 5).
- **Rate limiting / throttling**: none — single anonymous download per session, no
  streaming-token rate limiting either (the local WebGPU engine emits tokens as fast as
  it can generate them; `onToken` is called on every delta with no debouncing/throttling,
  which is the streaming-state-update pattern flagged in `docs/ARCHITECTURE.md` §8).

```mermaid
flowchart TD
    subgraph Browser["Browser tab (all app logic + ML runtimes)"]
        APP["App.tsx orchestration"]
        EMBLIB["embeddings.ts\n(Transformers.js wrapper)"]
        LLMLIB["llm.ts\n(WebLLM wrapper)"]
        WASM["Transformers.js WASM runtime\n(embedding inference)"]
        WEBGPU["WebLLM WebGPU runtime\n(generation inference)"]
    end

    HF[("Hugging Face model hub\nXenova/all-MiniLM-L6-v2\n~23MB, anonymous GET")]
    MLC[("MLC/WebLLM CDN\nLlama-3.2-1B-Instruct-q4f16_1-MLC\n~900MB, anonymous GET")]

    APP -->|loadEmbeddingModel| EMBLIB
    EMBLIB -->|"one-time download\n(cached via Cache API)"| HF
    HF -->|model weight shards| EMBLIB
    EMBLIB --> WASM
    APP -->|"embedText(note/question text)\nin-process only"| WASM

    APP -->|loadGenerationModel| LLMLIB
    LLMLIB -->|"one-time download\n(cached via Cache API)"| MLC
    MLC -->|model weight shards| LLMLIB
    LLMLIB --> WEBGPU
    APP -->|"prompt text (in-process only)"| WEBGPU
    WEBGPU -->|"streamed tokens (in-process only)"| APP

    style HF fill:#333,color:#fff
    style MLC fill:#333,color:#fff
```

---

## Summary of gaps this document intentionally surfaces

Several flows above (bootstrap failure, ingestion failure, streaming failure) share the
same root cause: **no `try/catch` exists anywhere in `src/`**. This is documented as a
known, accepted tradeoff in `docs/ARCHITECTURE.md` §8, not treated as a defect list here —
this document exists to make the *actual* runtime behavior traceable, including its rough
edges, so anyone extending the app knows exactly where unhandled rejections will surface
and what state the UI will be left in when they do.
