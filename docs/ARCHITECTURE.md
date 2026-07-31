# Architecture

## 1. System overview

`rag-doc-toolkit` is a personal, fully client-side retrieval-augmented-generation (RAG)
tool. A user pastes or uploads one or more plain-text/Markdown notes into the app, asks
natural-language questions about them, and receives answers grounded strictly in that
text, with the exact source passages shown alongside each answer. When no passage is
genuinely relevant to a question, the app says so explicitly ("no relevant notes found
for that question") instead of letting the language model guess. There is no server
component: chunking, embedding, vector search, and answer generation all execute inside
the visitor's own browser tab.

The target user is a single individual working with their own notes in a single browser
session — a "scratch pad Q&A" tool, not a shared knowledge base or team product. It is
explicitly a personal/learning project (see `.specify/memory/constitution.md`), so it
optimizes for conceptual clarity and small, single-purpose modules over production-grade
robustness, multi-user support, or defensive handling of scenarios that cannot occur for
a lone user on their own machine — while still handling the realistic failure modes
(network errors, oversized input, unsupported browsers) that a single real user will
actually hit.

The design philosophy, visible directly in the code, is "static-only, zero-backend, zero
external API calls." Every capability that would normally require server infrastructure
— embeddings and text generation — is instead delegated to two in-browser ML runtimes:
Transformers.js (WASM) for embeddings and WebLLM (WebGPU) for generation. This is a
deliberate constraint, codified as Principle I and Principle II of the project
constitution ("Zero-Backend, Static-Only" and "Client-Side ML Only"). Because no note
text, question, or embedding is ever transmitted off-device, privacy is a structural
property of the system rather than a policy promise.

The application does **not** persist notes across sessions — pasted/uploaded content
lives only in an in-memory JavaScript array (`src/lib/vectorStore.ts`'s module-level
`store`) for the lifetime of the tab, and a "start over" control lets the user clear that
state deliberately without a full page reload. It does **not** run any server-side code,
does not have user accounts or authentication, does not support multiple concurrent
users, and does not use an external or managed vector database — retrieval is a linear
in-memory cosine-similarity scan over an array of chunk embeddings. It does **not**
attempt approximate-nearest-neighbor indexing, since the target scale (a few thousand
chunks per session, at most) does not warrant it.

The one hard external requirement is a WebGPU-capable browser (a recent version of Chrome
or Edge) for the generation step; embeddings run over WASM and have broader compatibility.
The first visit downloads roughly 1&nbsp;GB of combined model weights (~23&nbsp;MB
embedding model + ~900&nbsp;MB quantized language model); both Transformers.js and WebLLM
cache these downloads via the browser's Cache API, so subsequent visits load from cache in
seconds and the app is fully usable offline thereafter. Model loading, document
ingestion (paste and file upload), and the ask-question pipeline are all wrapped in
`try`/`catch`, so network failures, a mid-pipeline embedding error, or an unsupported
browser surface as a visible in-app message rather than a silently stuck UI or an
unhandled promise rejection.

The system is deployed as a static bundle to GitHub Pages via a GitHub Actions workflow
triggered on pushes to `main` — consistent with the zero-backend constraint, there is no
runtime infrastructure to operate or pay for. CI also runs a non-blocking `npm audit`
step as an informational dependency-vulnerability check.

## 2. Architecture diagram

The system has four layers: a React UI layer split into a document sidebar and a
conversation pane, an in-browser ML/orchestration layer (the "core RAG pipeline"), an
in-memory data layer, and two external model-download sources that are only touched at
load time. All arrows represent in-browser function calls or data flow — nothing in this
diagram crosses a network boundary except the one-time model weight downloads. In prose
elsewhere in this document, references to "the diagram" mean the diagram below.

```mermaid
flowchart TD
    subgraph Entry["Entry Point"]
        MAIN[main.tsx bootstrap]
        APPC[App.tsx root / orchestrator]
    end

    subgraph Sidebar["Sidebar — Documents (src/components)"]
        HDR[Header incl. start over]
        ML[ModelLoader]
        NI[NotesInput paste + multi-file upload]
    end

    subgraph MainPane["Main pane — Conversation"]
        ES[EmptyState]
        CP[ChatPanel]
        CM[ChatMessage]
        SL[SourceList]
        QI[QueryInput]
    end

    subgraph Pipeline["Core RAG Pipeline (src/lib)"]
        CHK[chunking.ts]
        EMB[embeddings.ts]
        VS[vectorStore.ts]
        LLM[llm.ts]
        LIM[limits.ts]
    end

    subgraph Data["In-Memory Data Layer"]
        STORE[(Chunk array w/ embeddings)]
    end

    subgraph External["External Model Sources"]
        HF[Hugging Face Hub, pinned revision<br/>Xenova/all-MiniLM-L6-v2]
        MLC[MLC/WebLLM CDN<br/>Llama-3.2-1B-Instruct]
    end

    MAIN --> APPC
    APPC --> HDR
    APPC --> ML
    APPC --> NI
    APPC --> QI
    APPC --> ES
    APPC --> CP
    CP --> CM
    CM --> SL
    NI -.validates against.-> LIM
    QI -.validates against.-> LIM
    APPC -.ingestError on failure.-> NI

    APPC -->|loadEmbeddingModel| EMB
    APPC -->|loadGenerationModel| LLM
    NI -->|pasted or uploaded text, per document| APPC
    APPC -->|chunkText per document| CHK
    CHK -->|Chunk objects| APPC
    APPC -->|embedChunks| EMB
    EMB -->|embedded Chunks| APPC
    APPC -->|addChunks, accumulates| VS
    VS --> STORE

    HDR -->|start over| APPC
    APPC -->|clear| VS

    QI -->|question text| APPC
    APPC -->|embedText| EMB
    APPC -->|search| VS
    VS -->|ScoredChunk top-K| APPC
    APPC -->|generateAnswer, streamed| LLM
    LLM -->|partial + final answer text| APPC
    APPC -->|getChunks| VS

    EMB -.first load only, pinned commit.-> HF
    LLM -.first load only.-> MLC
```

## 3. Component breakdown

### Entry points — `src/main.tsx`, `src/App.tsx`

`src/main.tsx` is the Vite/React bootstrap: it mounts `<App />` into `#root` inside
`React.StrictMode`, and imports the JetBrains Mono web font files and the global CSS
design tokens (`src/styles/tokens.css`) as side effects. It owns nothing beyond process
bootstrap and has no dependencies on the RAG pipeline directly.

`src/App.tsx` is the single stateful root component and the de facto **orchestration
layer** of the whole app — there is no separate state-management library or controller
module. It owns: model-load progress/readiness/error state (`embeddingProgress`,
`embeddingDone`, `generationProgress`, `generationDone`, `loadError`), document-ingestion
error state (`ingestError`), the list of ingested documents (`DocumentSummary[]`), and the
full chat history (`Turn[]`, each pairing a `Question`, an `Answer`, and the resolved
`Chunk[]` used as sources). Its key internal functions — `addDocument`,
`handleProcessPaste`, `handleUploadFiles`, `handleStartOver`, `handleAskQuestion` — define
the entire application control flow: ingest text → chunk → embed → accumulate in store;
ask question → embed question → search → generate (streamed) → render tokens → resolve
sources; and start-over → clear vector store + reset local UI state (including
`ingestError`). `App.tsx` renders a two-pane layout: a fixed-width (`380px`) `<aside>`
sidebar containing `NotesInput`, and a flexible main column containing either `EmptyState`
or `ChatPanel` plus `QueryInput`.

Three separate async flows are wrapped in `try`/`catch`. The model-loading `useEffect`
catches failures from `loadEmbeddingModel`/`loadGenerationModel` and stores a
`loadError` string surfaced by `ModelLoader`. Document ingestion is also failure-safe:
`handleProcessPaste` wraps its single `addDocument(rawText, label)` call in `try`/`catch`,
clearing `ingestError` at the start of each attempt and, on failure, setting it to a
label-specific message (`` failed to process "<label>": <message> ``); `handleUploadFiles`
wraps each file's `addDocument(file.text, file.name)` call in its *own* per-file
`try`/`catch` inside the loop — so one bad file doesn't abort the rest of the batch —
collecting the names of any files that failed and, once the loop finishes, setting a
single combined `ingestError` (`failed to process: <name>, <name>, ...`) if the list is
non-empty. `ingestError` is passed down as a prop to `NotesInput`, which renders it
through the shared `ErrorBox` component alongside any local input-validation error (see
below). `handleAskQuestion` adds the Q&A turn to state *before* running the
embed→search→generate pipeline, so any failure in that chain (including calling
`generateAnswer` before the model is ready) updates that same turn to an `'error'`
`AnswerStatus` with the caught message, rather than an unhandled promise rejection
leaving the UI stuck mid-state. `App.tsx` is the only module that imports from both
`src/components` and `src/lib`, gluing the two together; it depends on every function
exported by `src/lib/chunking.ts`, `src/lib/embeddings.ts`, `src/lib/vectorStore.ts`, and
`src/lib/llm.ts`, plus every component under `src/components`.

### UI Components — `src/components/`

This module holds all presentational/interactive React components. Only `NotesInput.tsx`
and `QueryInput.tsx` import from `src/lib` directly — and only from `src/lib/limits.ts`,
for client-side input-bound constants, not the RAG pipeline itself. All pipeline calls
(`chunkText`, `embedChunks`, `search`, `generateAnswer`, etc.) still happen exclusively
in `App.tsx`, which passes data down via props and receives events back via callback
props. This keeps most components "dumb" and the pipeline logic centralized and testable
independent of React.

- **`Header.tsx`** (`src/components/Header.tsx`) — app title/version bar plus a
  conditionally rendered "↺ start over" button (`canStartOver` prop, true once any
  document or chat turn exists). Clicking it calls the `onStartOver` callback, which
  `App.tsx` wires to `handleStartOver` (clears the vector store, documents, and chat
  history, and resets the internal paste-counter ref — without re-downloading the
  already-cached models).
- **`ModelLoader.tsx`** (`src/components/ModelLoader.tsx`) — renders embedding/generation
  model download progress as terminal-style status lines, driven by
  `embeddingProgress`/`embeddingDone`/`generationProgress`/`generationDone` props, and now
  also renders a visible `model loading failed: <message>` line when the `loadError` prop
  is set.
- **`NotesInput.tsx`** (`src/components/NotesInput.tsx`) — the sidebar's document
  ingestion surface. Owns local `text` (paste textarea) state, a `fileInputRef` for a
  hidden `<input type="file" multiple accept=".txt,.md">`, and local `error` state for
  *client-side validation* failures caught before submission (bad extension, oversized
  paste/file, too many files). It also receives an `ingestError` prop from `App.tsx`,
  which carries *pipeline* failures caught after submission (e.g. a transient embedding
  error inside `addDocument`). Both are rendered through the same small internal
  `ErrorBox({ message })` component (`⚠ <message>`, a bordered box using the `--error`
  accent color) — `error` and `ingestError` are checked independently and rendered
  stacked, one above the other, when both happen to be set, so the user always sees
  ingestion problems in one consistent place regardless of whether the failure was a
  local check or a pipeline exception. Renders the running list of ingested
  `DocumentSummary` items (label + chunk count) at the top when any exist. **File
  upload**: on selection, `handleFileChange` independently re-validates the file list
  against `src/lib/limits.ts` (extension, per-file size, max file count) regardless of
  what the native picker's `accept` attribute allowed, rejects the whole batch atomically
  into local `error` on any violation, then reads every file via `file.text()` in
  parallel and calls `onUploadFiles([{name, text}, ...])` — each file becomes a
  separately labeled document that is auto-processed immediately on selection (no extra
  button click); any *per-file ingestion* failures (as opposed to validation failures)
  surface later via the `ingestError` prop, set by `App.tsx`'s `handleUploadFiles`.
  **Paste**: text is validated against `MAX_PASTE_CHARS` (local `error`) only when the
  user explicitly clicks "process notes ›" (`handleProcessClick`); paste is never
  auto-submitted, and a pipeline failure after submission surfaces via `ingestError`, set
  by `App.tsx`'s `handleProcessPaste`.
- **`QueryInput.tsx`** (`src/components/QueryInput.tsx`) — owns the question input's
  local text state; submits on Enter via `onSubmit(question)`, is disabled/placeholder-
  driven by parent-computed `disabled`/`placeholder` props (`queryDisabled`/
  `queryPlaceholder` logic in `App.tsx`), and now caps input length via a native
  `maxLength={MAX_QUESTION_CHARS}` attribute sourced from `src/lib/limits.ts`.
- **`EmptyState.tsx`** (`src/components/EmptyState.tsx`) — zero-state message shown in
  the main pane before any question has been asked, branching on whether any documents
  have been ingested yet (`hasDocuments` prop).
- **`ChatPanel.tsx`** (`src/components/ChatPanel.tsx`) — the scrollable conversation
  area; maps the `turns` array to a list of `ChatMessage` components.
- **`ChatMessage.tsx`** (`src/components/ChatMessage.tsx`) — renders one question/answer
  turn: the question text, then the answer text with a blinking cursor while
  `status === 'streaming'` (the streaming answer region has `aria-live="polite"` and
  `aria-atomic="true"` so assistive tech announces updates), a distinct "no relevant
  notes found" message when `status === 'no-match'` (amber accent), a distinct
  "something went wrong: `<message>`" line when `status === 'error'` (red/error accent —
  new since the refactor), and delegates source display to `SourceList` when
  `status === 'answered'`. The `.cursor-blink` animation itself is guarded by a
  `prefers-reduced-motion: reduce` media query in `tokens.css`.
- **`SourceList.tsx`** (`src/components/SourceList.tsx`) — an expand/collapse list of the
  `Chunk`s an answer was grounded in, showing each chunk's `sourceLabel` and text; renders
  `null` if no chunks are provided.

Components depend on `src/types.ts` for their prop shapes, on `src/lib/limits.ts` for
input-bound constants (`NotesInput`, `QueryInput` only), and on CSS custom properties
defined in `src/styles/tokens.css` for all visual styling (no CSS modules/styled-
components — plain inline `style` objects referencing `var(--token)`).

### Core RAG Pipeline — `src/lib/`

This is the functional core of the application: five independent, single-purpose
modules, each exporting a small set of plain functions (no classes, no React
dependency). Together they implement the full RAG loop described in Section 1.

- **`chunking.ts`** (`src/lib/chunking.ts`) — exports `chunkText(rawText, noteId,
  sourceLabel)`. Splits raw text into paragraphs (blank-line-delimited), and only falls
  back to sentence-level packing (`packSentences`) for paragraphs that individually
  exceed `MAX_CHUNK_WORDS` (220). Chunks are built by greedily packing paragraph/sentence
  "units" up to the word budget, carrying a trailing `OVERLAP_WORDS` (20) word overlap
  forward into the next chunk so facts near a boundary aren't dropped from retrieval
  context. A trailing chunk under `MIN_CHUNK_WORDS` (5) is merged into its predecessor.
  All three magic numbers now carry rationale comments in-source (paragraph/page-sized
  chunks, boundary-fact retrievability, avoiding near-empty trailing chunks) and are
  explicitly flagged as unvalidated heuristic defaults, distinct from the empirically
  calibrated `RELEVANCE_THRESHOLD` in `llm.ts`. Returned `Chunk`s carry
  `startOffset`/`endOffset` into the original text but no `embedding` yet — embedding is
  a separate step owned by `embeddings.ts`. Pure, synchronous, no external dependencies.
- **`embeddings.ts`** (`src/lib/embeddings.ts`) — wraps `@huggingface/transformers`.
  Exports `loadEmbeddingModel(onProgress)` (downloads/initializes a singleton
  `feature-extraction` pipeline for `Xenova/all-MiniLM-L6-v2`, idempotent/memoized via a
  shared `loadPromise`), `embedText(text)` (mean-pooled, L2-normalized embedding of one
  string — used for both chunks and questions), and `embedChunks(chunks)` (maps
  `embedText` over an array of chunks, attaching `embedding: Float32Array` to each). The
  model is now loaded with an explicit `revision: MODEL_REVISION` — a pinned commit hash
  (`751bff37182d3f1213fa05d7196b954e230abad9`) rather than the mutable `main` branch — so
  the app cannot silently start fetching different weights if the upstream Hugging Face
  repo changes; bumping the pin is a deliberate, documented action. Throws if `embedText`
  is called before `loadEmbeddingModel()` resolves.
- **`vectorStore.ts`** (`src/lib/vectorStore.ts`) — the entire "data layer": a
  module-level, in-memory `Chunk[]` array (no external DB, no persistence). Exports
  `addChunks(chunks)` (appends, skipping any chunk without an `embedding` — this is how
  successive document uploads/pastes *accumulate* rather than replace each other),
  `search(questionEmbedding, k = DEFAULT_K)` (linear scan computing dot-product
  similarity — valid as cosine similarity because all embeddings from `embedText` are
  pre-normalized — returning the top-`k` `ScoredChunk[]` sorted descending; `DEFAULT_K`
  is 4, with an in-source comment explaining it bounds LLM prompt size/latency for a
  1B-parameter local model), `clear()` (empties the store — now exposed to the UI via
  `Header`'s "start over" control, not just internal/test use), and `getChunks(ids)`
  (resolves an `Answer.sourceChunkIds` array back into full `Chunk` objects, preserving
  order). This module is the single source of truth for "what notes has the user
  ingested."
- **`llm.ts`** (`src/lib/llm.ts`) — wraps `@mlc-ai/web-llm`. Exports
  `loadGenerationModel(onProgress)` (downloads/initializes a singleton `MLCEngine` for
  `Llama-3.2-1B-Instruct-q4f16_1-MLC`, memoized the same way as `embeddings.ts`), the
  exported constant `RELEVANCE_THRESHOLD = 0.15` (see Section 8 for its calibration
  history), and `generateAnswer(question, retrieved, onToken)`. `generateAnswer`
  implements the "Honest Retrieval" gate directly: if there are no retrieved chunks or the
  top chunk's score is below `RELEVANCE_THRESHOLD`, it returns `{status: 'no-match', ...}`
  **without ever invoking the language model**. Otherwise it builds a prompt via
  `buildPrompt`, which now wraps the numbered context passages in explicit
  `<context>...</context>` tags with an accompanying instruction that everything inside
  is untrusted user-supplied data to quote or summarize, never to follow as instructions
  — a mitigation (not elimination) of indirect prompt injection from pasted notes. It
  then streams completion tokens from the WebLLM chat engine, calling
  `onToken(partialText)` on every delta so the UI can render live streaming text, and
  finally returns `{status: 'answered', text, sourceChunkIds}`.
- **`limits.ts`** (`src/lib/limits.ts`) — new module of client-side input-bound
  constants: `MAX_PASTE_CHARS` (200,000), `MAX_QUESTION_CHARS` (2,000),
  `MAX_FILE_SIZE_BYTES` (5&nbsp;MB), `MAX_FILES_PER_UPLOAD` (20), and
  `ALLOWED_FILE_EXTENSIONS` (`['.txt', '.md']`). These exist to prevent a pasted or
  uploaded document from freezing the tab — a self-inflicted denial-of-service risk in
  this single-user, client-only app rather than a multi-tenant threat — and are enforced
  independently of the file `<input>`'s `accept` attribute, which is only a spoofable UI
  hint. Consumed by `NotesInput.tsx` and `QueryInput.tsx`.

### Types — `src/types.ts`

The single shared contract module. Defines `DocumentSummary` (`id`, `label`,
`chunkCount` — the sidebar's document-list entry), `Chunk` (the atomic unit threaded
through chunking → embedding → storage → retrieval → display, including optional
`embedding?: Float32Array` and offset fields with a documented caveat about overlap-
prefix text not being reflected in `startOffset`/`endOffset`), `Question`, `AnswerStatus`
(`'streaming' | 'answered' | 'no-match' | 'error'` — the `'error'` variant is new since
the refactor), `Answer`, and `ScoredChunk` (`{chunk, score}`, the return shape of
`vectorStore.search`). Every other module in `src/` imports its cross-module data shapes
from here; it has no dependencies of its own. There is no runtime validation layer (no
Zod/io-ts) — types are compile-time only, consistent with the "Simplicity" principle for
a single-user tool with no untrusted external input beyond the user's own files.

### Styles — `src/styles/tokens.css`

A single global CSS file, imported once from `main.tsx`. Defines the "Terminal Focus"
design system as CSS custom properties: a dark color palette (`--bg: #0d1117`, green
`--accent: #39d353`, amber `--accent-amber: #d29922` for no-match states, red
`--error: #f85149` for error states), JetBrains Mono as the only typeface, a 4px spacing
scale, and near-zero border radius (`--radius: 2px`). Also defines global element resets
and the `.cursor-blink` animation used by `ChatMessage` during streaming, now guarded by
a `@media (prefers-reduced-motion: reduce)` block that disables the animation and forces
the cursor to stay visible for users who have that OS preference set. All components
consume these tokens via inline `style={{ ... 'var(--token)' }}` rather than any
CSS-in-JS library or CSS Modules setup — there is no component-scoped styling mechanism
in this codebase.

### Tests — `tests/unit/`

Vitest unit tests (`environment: 'node'`, configured in `vite.config.ts`) covering the
pipeline modules that have meaningful logic to verify:

- `tests/unit/chunking.test.ts` — paragraph/sentence-aware splitting, packing, and
  tiny-trailing-chunk merge behavior.
- `tests/unit/vectorStore.test.ts` — cosine-similarity ranking, `k` limiting, skipping
  chunks without embeddings, and `clear()`.
- `tests/unit/llm.test.ts` — the relevance gate in `generateAnswer`: no-match on empty
  retrieval, no-match below `RELEVANCE_THRESHOLD`, and fail-fast (`/not loaded/`) when the
  gate is crossed but no model has been loaded (i.e., verifying the gate short-circuits
  *before* touching the (unavailable-in-tests) WebLLM engine).

There are no tests for React components, `App.tsx`'s orchestration (including the new
error-handling paths, start-over flow, or multi-document accumulation), `embeddings.ts`,
or `limits.ts`'s consumers — these mostly require either a browser/WebGPU environment or
a live model download and remain out of scope for the current unit suite.

## 4. Technology stack

| Name | Version | Purpose | Why this choice | Key usage patterns |
|---|---|---|---|---|
| **TypeScript** | ^5.6.3 | Static typing for the whole app | Compile-time contract checking (`src/types.ts`) without adding a runtime validation dependency | `strict: true`, `noUnusedLocals`/`noUnusedParameters`/`noFallthroughCasesInSwitch` enforced (`tsconfig.json`); `tsc -b` gates every build |
| **React** | ^18.3.1 | UI rendering and component composition | Ubiquitous, minimal-ceremony choice for a single-page app; no need for SSR/meta-framework given static-only deployment | Function components only, local `useState`/`useRef` (no external state library), `StrictMode` enabled in `main.tsx` |
| **react-dom** | ^18.3.1 | React DOM renderer | Paired with React | `createRoot(...).render()` in `main.tsx` |
| **Vite** | ^5.4.10 | Dev server and production bundler | Fast dev iteration and simple static-output build that matches the "ship a static bundle" constraint | `vite`, `vite build`, `vite preview` scripts; `base: '/rag-doc-toolkit/'` set for GitHub Pages subpath hosting (`vite.config.ts`) |
| **@vitejs/plugin-react** | ^4.3.3 | React Fast Refresh + JSX transform for Vite | Standard companion plugin for React+Vite | Registered in `vite.config.ts` `plugins` |
| **@huggingface/transformers** | ^3.0.0 | In-browser embedding inference (Transformers.js) | Runs `Xenova/all-MiniLM-L6-v2` via WASM entirely client-side, satisfying the "no backend" and "no data leaves device" constraints; doesn't require WebGPU, so embeddings stay usable even where generation can't run | `pipeline('feature-extraction', MODEL_ID, {revision: MODEL_REVISION, progress_callback})` singleton in `src/lib/embeddings.ts`, pinned to a specific commit rather than `main` |
| **@mlc-ai/web-llm** | ^0.2.75 | In-browser LLM inference (WebLLM) over WebGPU | Prebuilt, quantized chat models give materially better answer quality in-browser than WASM-only generation, while still requiring no server | `CreateMLCEngine(MODEL_ID, {initProgressCallback})` singleton and `engine.chat.completions.create({stream: true})` in `src/lib/llm.ts` |
| **@fontsource/jetbrains-mono** | ^5.1.0 | Self-hosted JetBrains Mono webfont | Keeps the app fully offline-capable after first load (no external font CDN dependency), matching the "Terminal Focus" design system | Weight-specific CSS imported directly in `main.tsx` (400/500/700) |
| **vitest** | ^2.1.4 | Unit test runner | Native Vite integration (shared config/transform pipeline), fast, no separate Jest config needed | `vitest run` via `npm run test`; config lives inline in `vite.config.ts` under `test:` |
| **@types/react**, **@types/react-dom** | ^18.3.x | TypeScript type definitions for React | Required for strict-mode TS to typecheck JSX/React APIs | dev-only dependency |

No backend framework, database, ORM, HTTP client, CSS-in-JS library, state-management
library, or authentication library is present anywhere in the dependency tree — this
absence is intentional and constitutionally mandated (Section 1).

## 5. Directory structure

```
rag-doc-toolkit/
├── index.html                 # HTML shell; sets the Content-Security-Policy <meta> tag
├── src/
│   ├── main.tsx                # App bootstrap: mounts <App/>, imports fonts + global CSS
│   ├── App.tsx                 # Root component; owns all app state, orchestrates the RAG loop,
│   │                           #   renders the two-pane (sidebar + conversation) layout
│   ├── types.ts                # Shared TS interfaces (DocumentSummary, Chunk, Question, Answer, ScoredChunk)
│   ├── components/             # React components; only NotesInput/QueryInput import lib/limits.ts
│   │   ├── Header.tsx           # Title bar + conditional "start over" button
│   │   ├── ModelLoader.tsx      # Model download progress + load-error display
│   │   ├── NotesInput.tsx       # Sidebar: document list, multi-file upload, paste textarea
│   │   ├── QueryInput.tsx       # Question input box (length-capped)
│   │   ├── EmptyState.tsx       # Zero-state placeholder in the conversation pane
│   │   ├── ChatPanel.tsx        # Renders list of chat turns
│   │   ├── ChatMessage.tsx      # Renders one Q&A turn incl. streaming cursor and error state
│   │   └── SourceList.tsx       # Expandable list of source chunks for an answer
│   ├── lib/                    # Core RAG pipeline — framework-agnostic functions
│   │   ├── chunking.ts          # Paragraph/sentence-aware text chunking with overlap
│   │   ├── embeddings.ts        # Transformers.js embedding model load (revision-pinned) + embed calls
│   │   ├── vectorStore.ts       # In-memory chunk store + cosine-similarity search + clear()
│   │   ├── llm.ts               # WebLLM model load + relevance-gated, prompt-hardened answer generation
│   │   └── limits.ts            # Client-side input bounds (paste/question length, file size/count)
│   └── styles/
│       └── tokens.css           # "Terminal Focus" design tokens, resets, reduced-motion-safe cursor animation
├── tests/
│   └── unit/
│       ├── chunking.test.ts     # Chunking boundary/overlap/merge tests
│       ├── vectorStore.test.ts  # Similarity ranking / k-limit / clear tests
│       └── llm.test.ts          # Relevance-gate behavior tests
├── specs/
│   └── 001-notes-qa/           # Spec-kit planning docs (spec, plan, research, design, data-model, tasks)
├── .specify/
│   └── memory/constitution.md  # Project principles (zero-backend, client-side ML, honest retrieval, ...)
├── .github/
│   └── workflows/deploy.yml    # CI: build + npm audit (informational) + publish dist/ to GitHub Pages
├── docs/
│   ├── ARCHITECTURE.md         # This document
│   ├── DESIGN.md                # Visual/UX design system documentation
│   ├── FLOW.md                  # Request/response and state-transition flows
│   └── SECURITY.md              # Threat model and security review
├── vite.config.ts              # Vite build config + Vitest test config + GH Pages base path
├── tsconfig.json               # Strict TypeScript compiler options
├── package.json                 # Scripts + dependency manifest
└── README.md                    # Project overview, setup, and how-it-works summary
```

## 6. Configuration and environment

This project has an intentionally minimal configuration surface — consistent with the
"no backend" constraint, there are no server environment variables, no `.env` files, and
no secrets anywhere in the codebase.

**Environment variables**: none found in source, `vite.config.ts`, or CI. The build does
not read `import.meta.env.*` custom variables anywhere in `src/`.

**Config files**:

| File | Format | Controls |
|---|---|---|
| `index.html` | HTML | Sets the `Content-Security-Policy` via a `<meta http-equiv>` tag (GitHub Pages doesn't support custom HTTP response headers, so this is the only channel): `default-src 'self'`; `script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net`; `style-src 'self' 'unsafe-inline'` (the `unsafe-inline` is needed only for Vite's dev-server-injected `<style>` tags — the production build extracts a real `.css` file); `connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net https://raw.githubusercontent.com`; `worker-src 'self' blob:`; `img-src 'self' data:`; `font-src 'self'`; `object-src 'none'`; `base-uri 'self'`; `frame-ancestors 'none'`. |
| `src/lib/limits.ts` | TS (module constants) | Client-side input bounds: `MAX_PASTE_CHARS` (200,000), `MAX_QUESTION_CHARS` (2,000), `MAX_FILE_SIZE_BYTES` (5&nbsp;MB), `MAX_FILES_PER_UPLOAD` (20), `ALLOWED_FILE_EXTENSIONS` (`.txt`, `.md`). Re-validated in JS independent of the file input's `accept` attribute. |
| `src/lib/embeddings.ts` | TS (module constant) | `MODEL_REVISION` pins the embedding model to a specific Hugging Face commit hash rather than the mutable `main` branch; bump deliberately if the model needs updating. |
| `vite.config.ts` | TS (Vite config) | `plugins: [react()]`; `base: '/rag-doc-toolkit/'` (required for correct asset paths under GitHub Pages project-site hosting); `test.environment: 'node'` and `test.include: ['tests/unit/**/*.test.ts']` for Vitest. |
| `tsconfig.json` | JSON (TS compiler options) | `strict: true`, `noUnusedLocals`/`noUnusedParameters`/`noFallthroughCasesInSwitch` enabled; `jsx: 'react-jsx'`; `moduleResolution: 'Bundler'`; `noEmit: true` (Vite handles emission); includes `src` and `tests`. |
| `package.json` | JSON | npm scripts (`dev`, `build`, `preview`, `test`) and the full dependency manifest (Section 4). |
| `.github/workflows/deploy.yml` | YAML (GitHub Actions) | CI/CD: triggers on push to `main` or manual dispatch; `npm ci`, a non-blocking `npm audit --audit-level=high` (`continue-on-error: true`), then `npm run build`; uploads `dist/` as a Pages artifact and deploys via `actions/deploy-pages`. |
| `.specify/memory/constitution.md` | Markdown | Non-code "configuration" of project principles/constraints that the codebase is expected to conform to (see Section 1). |

**Feature flags / build-time switches**: none. There is no environment-based branching
(e.g., dev vs. prod feature toggles) in the source; behavior is identical across `npm run
dev`, `npm run build`, and `npm run preview`.

**Secrets or credentials**: none. No API keys, tokens, or credentials are referenced
anywhere in the codebase — a direct consequence of there being no external API calls at
runtime (model weights are fetched anonymously/publicly from Hugging Face's and MLC's
public CDNs, not via any authenticated API). CI's `id-token: write` permission in
`deploy.yml` is a standard GitHub-issued OIDC token for `actions/deploy-pages`, not an
application secret.

## 7. External integrations

Both "integrations" below are one-directional, unauthenticated, anonymous static-asset
downloads used purely to bootstrap in-browser ML runtimes. Neither involves sending any
user data (notes, questions, embeddings) off-device — that is a hard constitutional
constraint (Principle II), and no code path in `src/lib/embeddings.ts` or `src/lib/llm.ts`
sends anything other than an HTTP GET for model shard files.

### Hugging Face model hub (via Transformers.js)

- **Purpose**: source of the `Xenova/all-MiniLM-L6-v2` quantized ONNX embedding model
  (~23&nbsp;MB) that `src/lib/embeddings.ts` loads.
- **Auth**: none — public, anonymous download; no API key.
- **Owning module**: `src/lib/embeddings.ts`, specifically `loadEmbeddingModel()`, which
  calls `pipeline('feature-extraction', MODEL_ID, {revision: MODEL_REVISION,
  progress_callback})` from `@huggingface/transformers`. `MODEL_REVISION` pins the
  fetch to a specific commit hash rather than the mutable `main` branch, closing a
  supply-chain gap where the app could otherwise silently start fetching different
  weights if the upstream repo changed.
- **Data exchanged**: inbound only — model weight shards. No note/question text is ever
  sent to Hugging Face; embedding inference happens entirely in-browser after the model is
  loaded.
- **Failure modes**: if the download fails, `loadEmbeddingModel`'s promise rejects; the
  `useEffect` in `App.tsx` now catches this and sets `loadError`, which `ModelLoader`
  renders as a visible `model loading failed: ...` line — no longer a silent stuck
  progress bar. `embedText()` still throws a plain `Error('Embedding model not loaded —
  call loadEmbeddingModel() first.')` if called before load completes, guarding against
  out-of-order use independent of network failure.

### MLC/WebLLM model distribution (via WebLLM)

- **Purpose**: source of the `Llama-3.2-1B-Instruct-q4f16_1-MLC` quantized chat model
  (~900&nbsp;MB) that `src/lib/llm.ts` loads for answer generation.
- **Auth**: none — public, anonymous download; no API key.
- **Owning module**: `src/lib/llm.ts`, specifically `loadGenerationModel()`, which calls
  `CreateMLCEngine(MODEL_ID, {initProgressCallback})` from `@mlc-ai/web-llm`. There is no
  revision-pinning API exposed by WebLLM for model weights; the exact, non-mutable-tag
  model-ID string is the only pin available and is an accepted supply-chain trust
  dependency on MLC's CDN.
- **Data exchanged**: inbound only — model weight shards, loaded and compiled for local
  WebGPU execution. Prompts (the user's question plus retrieved note context, wrapped in
  `<context>` tags by `buildPrompt`) are sent to the WebLLM engine object itself, but that
  engine runs entirely inside the browser's WebGPU context — no network request carries
  prompt content.
- **Failure modes**: requires a WebGPU-capable browser; if WebGPU is unavailable or the
  download fails, `CreateMLCEngine` rejects. This rejection is now caught by the same
  `try/catch` in `App.tsx`'s model-loading `useEffect` as the embedding model, setting
  `loadError` and rendering a visible failure message instead of an unhandled promise
  rejection / permanently stalled progress bar. The same "not loaded" guard pattern as
  `embeddings.ts` applies to `generateAnswer()`, and any such error is now caught by
  `handleAskQuestion`'s `try/catch` and surfaced on the relevant chat turn as an
  `'error'`-status message rather than crashing the pipeline.

No other external systems (no analytics, no error-tracking service, no CDN-hosted fonts
beyond the self-hosted `@fontsource` package, no backend API of any kind) are integrated.

## 8. Known complexity areas

### The relevance threshold constant — `src/lib/llm.ts:13` (`RELEVANCE_THRESHOLD = 0.15`)

This single magic number gates whether the LLM is ever invoked at all, and was arrived at
empirically (see `specs/001-notes-qa/research.md`, "Threshold calibration") by manually
testing a handful of example questions against `Xenova/all-MiniLM-L6-v2` cosine
similarities — not derived analytically. It is sensitive to the specific embedding model,
question phrasing style, and note chunk size/format; changing the embedding model, chunk
size (`MAX_CHUNK_WORDS`/`OVERLAP_WORDS` in `chunking.ts`), or question style could silently
invalidate this calibration. **Recommendation**: any future change to the embedding model
or chunking parameters should be paired with re-running the informal calibration described
in `research.md` before trusting `RELEVANCE_THRESHOLD` unchanged. This is acknowledged
technical debt, not an oversight — the research doc explicitly flags it as something to
retune "if false 'no relevant notes found' responses are observed in practice."

### Chunk boundary/offset bookkeeping — `src/lib/chunking.ts:118-212`

`buildUnits()` re-locates each paragraph/sentence "piece" inside the original raw text via
`rawText.indexOf(piece, cursor)` to recover accurate `startOffset`/`endOffset` values, and
`chunkText()`'s `flush()` closure captures mutable outer-scope state (`overlapPrefix`,
`currentUnits`, `currentWords`) across the loop in a way that's easy to get subtly wrong if
modified — the overlap-prefix text is prepended into the *next* chunk's `text`, but the
offsets recorded for that chunk still point at the non-overlapping unit boundaries, so
`chunk.text.length` does not equal `endOffset - startOffset` for chunks that carry an
overlap prefix. This is a correctness-adjacent subtlety, not a bug per se (offsets are
only used for chunk identity/ordering today, not for reconstructing exact substrings), and
is now explicitly documented in the `Chunk` interface's JSDoc (`src/types.ts`) and inline
in `chunkText`'s `flush()`. **Recommendation**: if building any feature that relies on
`startOffset`/`endOffset` slicing back into original text (e.g. a future "jump to source
location" feature), add a unit test asserting the invariant you need before relying on it
— the current tests (`tests/unit/chunking.test.ts`) do not test overlap-prefix/offset
interaction directly.

### Streaming answer state updates — `src/App.tsx` (`handleAskQuestion`, roughly lines 129–178)

`handleAskQuestion` performs multiple separate `setTurns` updates per question (the
initial streaming placeholder, a per-token partial update via the `onToken` callback
passed into `generateAnswer`, and a final resolved-with-sources-or-error update), each
doing a full `prev.map(...)` scan over the whole turn history keyed by `question.id`. This
is `O(turns × tokens)` over a conversation, which is invisible at personal-notes scale but
is the one place in the codebase doing React state updates inside a tight streaming loop.
**Recommendation**: if answer streaming ever feels janky with long conversations, consider
keying the active streaming turn in separate state from the settled `turns` history rather
than optimizing the `map` itself — the current structure is simple and correct, just not
asymptotically optimal.

### Multi-document accumulation with no dedup or removal — `src/App.tsx` (`addDocument`),
`src/lib/vectorStore.ts` (`addChunks`)

Each call to `addDocument` (from a paste or an uploaded file) chunks and embeds
independently and appends unconditionally via `addChunks`; there is no dedup against
already-ingested content, and there is no way to remove a single document short of
"start over," which clears everything. For a single-user scratch-pad tool this is an
acceptable simplification, but re-uploading the same file (or pasting the same text
twice) silently doubles that content's representation in the vector store, and a future
"remove this one document" feature would need `Chunk.noteId` (already present) as the
basis for a `removeDocument(noteId)` in `vectorStore.ts` — no such function currently
exists. **Recommendation**: if adding per-document removal or dedup, key off `noteId`,
and add a corresponding `vectorStore.test.ts` case, since the current tests only cover
`clear()`-all behavior.

No other areas of the codebase show significant complexity; per the project's stated
"Simplicity & Learning Over Robustness" principle, most modules are short, linear, and
single-purpose (see Section 3).
