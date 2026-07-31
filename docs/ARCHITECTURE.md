# Architecture

## 1. System overview

`rag-doc-toolkit` is a personal, fully client-side retrieval-augmented-generation (RAG)
tool. A user pastes or uploads plain-text/Markdown notes into the app, asks natural
language questions about them, and receives answers grounded strictly in the pasted
text, with the exact source passages shown alongside each answer. When no passage is
genuinely relevant to a question, the app says so explicitly ("no relevant notes found
for that question") instead of letting the language model guess. There is no server
component: chunking, embedding, vector search, and answer generation all execute inside
the visitor's own browser tab.

The target user is a single individual working with their own notes in a single browser
session — a "scratch pad Q&A" tool, not a shared knowledge base or team product. It is
explicitly a personal/learning project (see `.specify/memory/constitution.md`), so it
optimizes for conceptual clarity and small, single-purpose modules over production-grade
robustness, multi-user support, or defensive error handling for scenarios that cannot
occur for a lone user on their own machine.

The design philosophy, visible directly in the code, is "static-only, zero-backend, zero
external API calls." Every capability that would normally require server infrastructure
— embeddings and text generation — is instead delegated to two in-browser ML runtimes:
Transformers.js (WASM) for embeddings and WebLLM (WebGPU) for generation. This is a
deliberate constraint, not an accident of scope: it is codified as Principle I and
Principle II of the project constitution ("Zero-Backend, Static-Only" and "Client-Side ML
Only"). Because no note text, question, or embedding is ever transmitted off-device,
privacy is a structural property of the system rather than a policy promise.

The application does **not** persist notes across sessions — pasted/uploaded content
lives only in an in-memory JavaScript array for the lifetime of the tab (Principle III,
"Session-Ephemeral Notes"). It does **not** run any server-side code, does not have user
accounts or authentication, does not support multiple concurrent users, and does not use
an external or managed vector database — retrieval is a linear in-memory cosine-similarity
scan over an array of chunk embeddings. It does **not** attempt approximate-nearest-neighbor
indexing, since the target scale (a few thousand chunks per session, at most) does not
warrant it.

The one hard external requirement is a WebGPU-capable browser (a recent version of Chrome
or Edge) for the generation step; embeddings run over WASM and have broader compatibility.
The first visit downloads roughly 1&nbsp;GB of combined model weights (~23&nbsp;MB
embedding model + ~900&nbsp;MB quantized language model); both Transformers.js and WebLLM
cache these downloads via the browser's Cache API, so subsequent visits load from cache in
seconds and the app is fully usable offline thereafter.

The system is deployed as a static bundle to GitHub Pages via a GitHub Actions workflow
triggered on pushes to `main` — consistent with the zero-backend constraint, there is no
runtime infrastructure to operate or pay for.

## 2. Architecture diagram

The system has four layers: a React UI layer, an in-browser ML/orchestration layer (the
"core RAG pipeline"), an in-memory data layer, and two external model-download sources
that are only touched at load time. All arrows represent in-browser function calls or
data flow — nothing in this diagram crosses a network boundary except the one-time model
weight downloads.

```mermaid
flowchart TD
    subgraph Entry["Entry Points"]
        MAIN[main.tsx bootstrap]
        APPC[App.tsx root component]
    end

    subgraph UI["UI Components (src/components)"]
        HDR[Header]
        ML[ModelLoader]
        NI[NotesInput]
        QI[QueryInput]
        ES[EmptyState]
        CP[ChatPanel]
        CM[ChatMessage]
        SL[SourceList]
    end

    subgraph Pipeline["Core RAG Pipeline (src/lib)"]
        CHK[chunking.ts]
        EMB[embeddings.ts]
        VS[vectorStore.ts]
        LLM[llm.ts]
    end

    subgraph Data["In-Memory Data Layer"]
        STORE[(Chunk array w/ embeddings)]
    end

    subgraph External["External Model Sources"]
        HF[Hugging Face model hub<br/>Xenova/all-MiniLM-L6-v2]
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

    APPC -->|loadEmbeddingModel| EMB
    APPC -->|loadGenerationModel| LLM
    NI -->|raw note text| APPC
    APPC -->|chunkText| CHK
    CHK -->|Chunk objects| APPC
    APPC -->|embedChunks| EMB
    EMB -->|embedded Chunks| APPC
    APPC -->|addChunks| VS
    VS --> STORE

    QI -->|question text| APPC
    APPC -->|embedText| EMB
    APPC -->|search| VS
    VS -->|ScoredChunk top-K| APPC
    APPC -->|generateAnswer| LLM
    LLM -->|streamed answer text| APPC
    APPC -->|getChunks| VS

    EMB -.first load only.-> HF
    LLM -.first load only.-> MLC
```

Node-by-node detail is expanded in Section 3. In prose elsewhere in this document,
references to "the diagram" mean the diagram above.

## 3. Component breakdown

### Entry points — `src/main.tsx`, `src/App.tsx`

`src/main.tsx` is the Vite/React bootstrap: it mounts `<App />` into `#root` inside
`React.StrictMode`, and imports the JetBrains Mono web font files and the global CSS
design tokens (`src/styles/tokens.css`) as side effects. It owns nothing beyond process
bootstrap and has no dependencies on the RAG pipeline directly.

`src/App.tsx` is the single stateful root component and the de facto **orchestration
layer** of the whole app — there is no separate state-management library or controller
module. It owns: model-load progress/readiness state, the list of ingested documents
(`DocumentSummary[]`), and the full chat history (`Turn[]`, each pairing a `Question`, an
`Answer`, and the resolved `Chunk[]` used as sources). Its public surface is implicit (it
is a default-exported component, not a library), but its key internal functions —
`addDocument`, `handleProcessPaste`, `handleUploadFiles`, `handleAskQuestion` — define the
entire application control flow: ingest text → chunk → embed → store; ask question →
embed question → search → generate → render streaming tokens → resolve sources. `App.tsx`
is the only module that imports from both `src/components` and `src/lib`, gluing the two
together. It depends on every function exported by `src/lib/chunking.ts`,
`src/lib/embeddings.ts`, `src/lib/vectorStore.ts`, and `src/lib/llm.ts`, plus every
component under `src/components`.

### Components — `src/components/`

This module holds all presentational/interactive React components; none of them import
from `src/lib` directly — all pipeline calls happen in `App.tsx`, which passes data down
via props and receives events back via callback props. This keeps the components "dumb"
and the pipeline logic centralized and testable independent of React.

- **`Header.tsx`** — static app title/version bar. No props, no state.
- **`ModelLoader.tsx`** (`src/components/ModelLoader.tsx`) — renders embedding/generation
  model download progress as terminal-style status lines; purely presentational, driven
  by `embeddingProgress`/`embeddingDone`/`generationProgress`/`generationDone` props.
- **`NotesInput.tsx`** (`src/components/NotesInput.tsx`) — owns the local `text` textarea
  state and the hidden file `<input>` ref; on submit calls `onProcessPaste(text)`, and on
  file selection reads each `File` via `file.text()` and calls
  `onUploadFiles([{name, text}, ...])`. Also renders the running list of ingested
  `DocumentSummary` items. Accepts `.txt` and `.md` files only.
- **`QueryInput.tsx`** (`src/components/QueryInput.tsx`) — owns the question input's local
  text state; submits on Enter via `onSubmit(question)`, and is disabled/placeholder-driven
  by parent-computed `disabled`/`placeholder` props (see `queryDisabled`/`queryPlaceholder`
  logic in `App.tsx`).
- **`EmptyState.tsx`** — zero-state message, branches on whether any documents have been
  ingested yet (`hasDocuments` prop).
- **`ChatPanel.tsx`** — maps the `turns` array to a list of `ChatMessage` components.
- **`ChatMessage.tsx`** — renders one question/answer turn: the question text, the answer
  text (with a blinking cursor while `status === 'streaming'`), a distinct "no relevant
  notes found" message when `status === 'no-match'`, and delegates source display to
  `SourceList` when `status === 'answered'`.
- **`SourceList.tsx`** — an expand/collapse list of the `Chunk`s an answer was grounded in,
  showing each chunk's `sourceLabel` and text.

Components depend only on `src/types.ts` for their prop shapes and on CSS custom
properties defined in `src/styles/tokens.css` for all visual styling (no CSS
modules/styled-components — plain inline `style` objects referencing `var(--token)`).

### Core RAG Pipeline — `src/lib/`

This is the functional core of the application: four independent, single-purpose modules,
each exporting a small set of plain functions (no classes, no React dependency). Together
they implement the full RAG loop described in Section 1.

- **`chunking.ts`** (`src/lib/chunking.ts`) — exports `chunkText(rawText, noteId,
  sourceLabel)`. Splits raw text into paragraphs (blank-line-delimited), and only falls
  back to sentence-level packing (`packSentences`) for paragraphs that individually exceed
  `MAX_CHUNK_WORDS` (220). Chunks are built by greedily packing paragraph/sentence "units"
  up to the word budget, carrying a trailing `OVERLAP_WORDS` (20) word overlap forward into
  the next chunk so facts near a boundary aren't dropped from retrieval context. A trailing
  chunk under `MIN_CHUNK_WORDS` (5) is merged into its predecessor. Returned `Chunk`s carry
  `startOffset`/`endOffset` into the original text but no `embedding` yet — embedding is a
  separate step owned by `embeddings.ts`. Pure, synchronous, no external dependencies.
- **`embeddings.ts`** (`src/lib/embeddings.ts`) — wraps `@huggingface/transformers`.
  Exports `loadEmbeddingModel(onProgress)` (downloads/initializes a singleton
  `feature-extraction` pipeline for `Xenova/all-MiniLM-L6-v2`, idempotent/memoized via a
  shared `loadPromise`), `embedText(text)` (mean-pooled, L2-normalized embedding of one
  string — used for both chunks and questions), and `embedChunks(chunks)` (maps
  `embedText` over an array of chunks, attaching `embedding: Float32Array` to each).
  Throws if called before `loadEmbeddingModel()` resolves.
- **`vectorStore.ts`** (`src/lib/vectorStore.ts`) — the entire "data layer": a
  module-level, in-memory `Chunk[]` array (no external DB, no persistence). Exports
  `addChunks(chunks)` (appends, skipping any chunk without an `embedding`), `search
  (questionEmbedding, k = 4)` (linear scan computing dot-product similarity — valid as
  cosine similarity because all embeddings from `embedText` are pre-normalized — returning
  the top-`k` `ScoredChunk[]` sorted descending), `clear()`, and `getChunks(ids)` (resolves
  an `Answer.sourceChunkIds` array back into full `Chunk` objects, preserving order). This
  module is the single source of truth for "what notes has the user ingested."
- **`llm.ts`** (`src/lib/llm.ts`) — wraps `@mlc-ai/web-llm`. Exports
  `loadGenerationModel(onProgress)` (downloads/initializes a singleton `MLCEngine` for
  `Llama-3.2-1B-Instruct-q4f16_1-MLC`, memoized the same way as `embeddings.ts`), the
  exported constant `RELEVANCE_THRESHOLD = 0.15` (see Section 8 for its calibration
  history), and `generateAnswer(question, retrieved, onToken)`. `generateAnswer`
  implements the "Honest Retrieval" gate directly: if there are no retrieved chunks or the
  top chunk's score is below `RELEVANCE_THRESHOLD`, it returns `{status: 'no-match', ...}`
  **without ever invoking the language model**. Otherwise it builds a numbered-context
  prompt (`buildPrompt`) and streams completion tokens from the WebLLM chat engine, calling
  `onToken(partialText)` on every delta so the UI can render live streaming text, and
  finally returns `{status: 'answered', text, sourceChunkIds}`.

### Types — `src/types.ts`

The single shared contract module. Defines `DocumentSummary`, `Chunk` (the atomic unit
threaded through chunking → embedding → storage → retrieval → display, including optional
`embedding?: Float32Array`), `Question`, `AnswerStatus` (`'streaming' | 'answered' |
'no-match'`), `Answer`, and `ScoredChunk` (`{chunk, score}`, the return shape of
`vectorStore.search`). Every other module in `src/` imports its cross-module data shapes
from here; it has no dependencies of its own. There is no runtime validation layer (no
Zod/io-ts) — types are compile-time only, consistent with the "Simplicity" principle for a
single-user tool with no untrusted external input beyond the user's own files.

### Styles — `src/styles/tokens.css`

A single global CSS file, imported once from `main.tsx`. Defines the "Terminal Focus"
design system as CSS custom properties: a dark color palette (`--bg: #0d1117`, single
green `--accent: #39d353`), JetBrains Mono as the only typeface, a 4px spacing scale, and
near-zero border radius (`--radius: 2px`). Also defines global element resets and the
`.cursor-blink` animation used by `ChatMessage` during streaming. All components consume
these tokens via inline `style={{ ... 'var(--token)' }}` rather than any CSS-in-JS
library or CSS Modules setup — there is no component-scoped styling mechanism in this
codebase.

### Tests — `tests/unit/`

Vitest unit tests (`environment: 'node'`, configured in `vite.config.ts`) covering the
pipeline modules that have meaningful logic to verify:

- `tests/unit/chunking.test.ts` — paragraph/sentence-aware splitting and overlap behavior.
- `tests/unit/vectorStore.test.ts` — cosine-similarity ranking, `k` limiting, skipping
  chunks without embeddings, and `clear()`.
- `tests/unit/llm.test.ts` — the relevance gate in `generateAnswer`: no-match on empty
  retrieval, no-match below `RELEVANCE_THRESHOLD`, and fail-fast (`/not loaded/`) when the
  gate is crossed but no model has been loaded (i.e., verifying the gate short-circuits
  *before* touching the (unavailable-in-tests) WebLLM engine).

There are no tests for React components, `App.tsx`'s orchestration, or `embeddings.ts` —
these all require either a browser/WebGPU environment or a live model download and are out
of scope for the current unit suite.

## 4. Technology stack

| Name | Version | Purpose | Why this choice | Key usage patterns |
|---|---|---|---|---|
| **TypeScript** | ^5.6.3 | Static typing for the whole app | Compile-time contract checking (`src/types.ts`) without adding a runtime validation dependency | `strict: true`, `noUnusedLocals`/`noUnusedParameters` enforced (`tsconfig.json`); `tsc -b` gates every build |
| **React** | ^18.3.1 | UI rendering and component composition | Ubiquitous, minimal-ceremony choice for a single-page app; no need for SSR/meta-framework given static-only deployment | Function components only, `useState`/`useReducer`-style local state (no external state library), `StrictMode` enabled in `main.tsx` |
| **react-dom** | ^18.3.1 | React DOM renderer | Paired with React | `createRoot(...).render()` in `main.tsx` |
| **Vite** | ^5.4.10 | Dev server and production bundler | Fast dev iteration and simple static-output build that matches the "ship a static bundle" constraint | `vite`, `vite build`, `vite preview` scripts; `base: '/rag-doc-toolkit/'` set for GitHub Pages subpath hosting (`vite.config.ts`) |
| **@vitejs/plugin-react** | ^4.3.3 | React Fast Refresh + JSX transform for Vite | Standard companion plugin for React+Vite | Registered in `vite.config.ts` `plugins` |
| **@huggingface/transformers** | ^3.0.0 | In-browser embedding inference (Transformers.js) | Runs `Xenova/all-MiniLM-L6-v2` via WASM entirely client-side, satisfying the "no backend" and "no data leaves device" constraints; doesn't require WebGPU, so embeddings stay usable even where generation can't run | `pipeline('feature-extraction', MODEL_ID, {progress_callback})` singleton in `src/lib/embeddings.ts` |
| **@mlc-ai/web-llm** | ^0.2.75 | In-browser LLM inference (WebLLM) over WebGPU | Prebuilt, quantized chat models give materially better answer quality in-browser than WASM-only generation (per `specs/001-notes-qa/research.md`), while still requiring no server | `CreateMLCEngine(MODEL_ID, {initProgressCallback})` singleton and `engine.chat.completions.create({stream: true})` in `src/lib/llm.ts` |
| **@fontsource/jetbrains-mono** | ^5.1.0 | Self-hosted JetBrains Mono webfont | Keeps the app fully offline-capable after first load (no external font CDN dependency), matching the "Terminal Focus" design system | Weight-specific CSS imported directly in `main.tsx` (400/500/700) |
| **vitest** | ^2.1.4 | Unit test runner | Native Vite integration (shared config/transform pipeline), fast, no separate Jest config needed | `vitest run` via `npm run test`; config lives inline in `vite.config.ts` under `test:` |
| **@types/react**, **@types/react-dom** | ^18.3.x | TypeScript type definitions for React | Required for strict-mode TS to typecheck JSX/React APIs | dev-only dependency |

No backend framework, database, ORM, HTTP client, CSS-in-JS library, state-management
library, or authentication library is present anywhere in the dependency tree — this
absence is intentional and constitutionally mandated (Section 1).

## 5. Directory structure

```
rag-doc-toolkit/
├── src/
│   ├── main.tsx              # App bootstrap: mounts <App/>, imports fonts + global CSS
│   ├── App.tsx                # Root component; owns all app state and orchestrates the RAG loop
│   ├── types.ts               # Shared TS interfaces (DocumentSummary, Chunk, Question, Answer, ScoredChunk)
│   ├── components/            # Presentational/interactive React components (no lib/ imports)
│   │   ├── Header.tsx          # Static title bar
│   │   ├── ModelLoader.tsx     # Model download progress display
│   │   ├── NotesInput.tsx      # Paste/upload notes UI
│   │   ├── QueryInput.tsx      # Question input box
│   │   ├── EmptyState.tsx      # Zero-state placeholder
│   │   ├── ChatPanel.tsx       # Renders list of chat turns
│   │   ├── ChatMessage.tsx     # Renders one Q&A turn incl. streaming cursor
│   │   └── SourceList.tsx      # Expandable list of source chunks for an answer
│   ├── lib/                   # Core RAG pipeline — framework-agnostic functions
│   │   ├── chunking.ts         # Paragraph/sentence-aware text chunking with overlap
│   │   ├── embeddings.ts       # Transformers.js embedding model load + embed calls
│   │   ├── vectorStore.ts      # In-memory chunk store + cosine-similarity search
│   │   └── llm.ts              # WebLLM model load + relevance-gated answer generation
│   └── styles/
│       └── tokens.css          # "Terminal Focus" design tokens + global CSS resets
├── tests/
│   └── unit/
│       ├── chunking.test.ts    # Chunking boundary/overlap tests
│       ├── vectorStore.test.ts # Similarity ranking / k-limit / clear tests
│       └── llm.test.ts         # Relevance-gate behavior tests
├── specs/
│   └── 001-notes-qa/          # Spec-kit planning docs (spec, plan, research, design, data-model, tasks)
├── .specify/
│   └── memory/constitution.md # Project principles (zero-backend, client-side ML, honest retrieval, ...)
├── .github/
│   └── workflows/deploy.yml   # CI: build + publish dist/ to GitHub Pages on push to main
├── docs/
│   └── ARCHITECTURE.md        # This document
├── vite.config.ts             # Vite build config + Vitest test config + GH Pages base path
├── tsconfig.json              # Strict TypeScript compiler options
├── package.json                # Scripts + dependency manifest
└── README.md                   # Project overview, setup, and how-it-works summary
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
| `vite.config.ts` | TS (Vite config) | `plugins: [react()]`; `base: '/rag-doc-toolkit/'` (required for correct asset paths under GitHub Pages project-site hosting); `test.environment: 'node'` and `test.include: ['tests/unit/**/*.test.ts']` for Vitest |
| `tsconfig.json` | JSON (TS compiler options) | `strict: true`, `noUnusedLocals`/`noUnusedParameters`/`noFallthroughCasesInSwitch` enabled; `jsx: 'react-jsx'`; `moduleResolution: 'Bundler'`; `noEmit: true` (Vite handles emission); includes `src` and `tests` |
| `package.json` | JSON | npm scripts (`dev`, `build`, `preview`, `test`) and the full dependency manifest (Section 4) |
| `.github/workflows/deploy.yml` | YAML (GitHub Actions) | CI/CD: triggers on push to `main` or manual dispatch; `npm ci && npm run build`; uploads `dist/` as a Pages artifact and deploys via `actions/deploy-pages` |
| `.specify/memory/constitution.md` | Markdown | Non-code "configuration" of project principles/constraints that the codebase is expected to conform to (see Section 1) |

**Feature flags / build-time switches**: none. There is no environment-based branching
(e.g., dev vs. prod feature toggles) in the source; behavior is identical across `npm run
dev`, `npm run build`, and `npm run preview`.

**Secrets or credentials**: none. No API keys, tokens, or credentials are referenced
anywhere in the codebase — a direct consequence of there being no external API calls at
runtime (model weights are fetched anonymously/publicly from Hugging Face's and MLC's
public CDNs, not via any authenticated API).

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
  calls `pipeline('feature-extraction', MODEL_ID, {progress_callback})` from
  `@huggingface/transformers`.
- **Data exchanged**: inbound only — model weight shards. No note/question text is ever
  sent to Hugging Face; embedding inference happens entirely in-browser after the model is
  loaded.
- **Failure modes**: if the download fails or is slow, `loadEmbeddingModel`'s returned
  promise simply doesn't resolve/rejects; `App.tsx` has no explicit retry or error UI for
  this case — the app will appear stuck at the "loading embedding model" status line
  (see Section 8). `embedText()` throws a plain `Error('Embedding model not loaded — call
  loadEmbeddingModel() first.')` if called before load completes, guarding against
  out-of-order use rather than against network failure.

### MLC/WebLLM model distribution (via WebLLM)

- **Purpose**: source of the `Llama-3.2-1B-Instruct-q4f16_1-MLC` quantized chat model
  (~900&nbsp;MB) that `src/lib/llm.ts` loads for answer generation.
- **Auth**: none — public, anonymous download; no API key.
- **Owning module**: `src/lib/llm.ts`, specifically `loadGenerationModel()`, which calls
  `CreateMLCEngine(MODEL_ID, {initProgressCallback})` from `@mlc-ai/web-llm`.
- **Data exchanged**: inbound only — model weight shards, loaded and compiled for local
  WebGPU execution. Prompts (the user's question plus retrieved note context) are sent to
  the WebLLM engine object itself, but that engine runs entirely inside the browser's
  WebGPU context — no network request carries prompt content.
- **Failure modes**: requires a WebGPU-capable browser; if WebGPU is unavailable,
  `CreateMLCEngine` is expected to reject, but there is no explicit `try/catch` or
  fallback UI around `loadGenerationModel()` in `App.tsx` — an unsupported browser will
  surface as an unhandled promise rejection / stalled progress bar rather than a friendly
  error message (see Section 8). Same "not loaded" guard pattern as `embeddings.ts`
  applies to `generateAnswer()`.

No other external systems (no analytics, no error-tracking service, no CDN-hosted fonts
beyond the self-hosted `@fontsource` package, no backend API of any kind) are integrated.

## 8. Known complexity areas

### Model-load failure handling — `src/App.tsx:43-53`

The `useEffect` that kicks off `loadEmbeddingModel()` then `loadGenerationModel()` has no
error handling: if either promise rejects (network failure, unsupported browser/no WebGPU,
CORS issue, etc.), the `async` IIFE inside the effect throws unhandled, `embeddingDone`/
`generationDone` never flip to `true`, and the UI is left permanently showing "loading" at
whatever percentage it last reached — with no user-facing error message or retry
affordance. This is a reasonable simplification for a personal tool (Principle V) but is
the single biggest "silent failure" risk in the app. **Recommendation**: if extending this
code, wrap the load calls in `try/catch` and add an explicit error state string that
`ModelLoader` can render, rather than adding broad defensive error handling elsewhere.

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

### Chunk boundary/offset bookkeeping — `src/lib/chunking.ts:106-194`

`buildUnits()` re-locates each paragraph/sentence "piece" inside the original raw text via
`rawText.indexOf(piece, cursor)` to recover accurate `startOffset`/`endOffset` values, and
`chunkText()`'s `flush()` closure captures mutable outer-scope state (`overlapPrefix`,
`currentUnits`, `currentWords`) across the loop in a way that's easy to get subtly wrong if
modified (e.g., the overlap-prefix text is prepended into the *next* chunk's `text` but the
offsets recorded for that chunk still point at the non-overlapping unit boundaries, so
`chunk.text.length` does not equal `endOffset - startOffset` for chunks that carry an
overlap prefix). This is a correctness-adjacent subtlety, not a bug per se (offsets are
only used for chunk identity, not for reconstructing exact substrings), but it is easy to
misuse if a future feature (e.g., "jump to source location in original note") assumes
`text` and `[startOffset, endOffset)` are equivalent. **Recommendation**: if building any
feature that relies on `startOffset`/`endOffset` slicing back into original text, add a
unit test asserting the invariant you need before relying on it, since the current tests
(`tests/unit/chunking.test.ts`) do not appear to test overlap-prefix/offset interaction
directly.

### Streaming answer state updates — `src/App.tsx:110-150`

`handleAskQuestion` performs three separate `setTurns` updates per question (initial
streaming placeholder, per-token partial update via the `onToken` callback passed into
`generateAnswer`, and the final resolved-with-sources update), each doing a full
`prev.map(...)` scan over the whole turn history keyed by `question.id`. This is
`O(turns × tokens)` over a conversation, which is invisible at personal-notes scale but is
the one place in the codebase doing React state updates inside a tight streaming loop.
**Recommendation**: if answer streaming ever feels janky with long conversations, consider
keyeing the active streaming turn in separate state from the settled `turns` history rather
than optimizing the `map` itself — the current structure is simple and correct, just not
asymptotically optimal.

No other areas of the codebase show significant complexity; per the project's stated
"Simplicity & Learning Over Robustness" principle, most modules are short, linear, and
single-purpose (see Section 3).
