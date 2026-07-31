# Design Decisions

This document captures the **why** behind `rag-doc-toolkit`'s significant architectural
and implementation choices — as distinct from `docs/ARCHITECTURE.md` (the **what**, static
module structure) and `docs/FLOW.md` (the **how**, runtime behavior). Where intent is not
explicit in code or comments, it is inferred and flagged as such.

Primary sources of ground truth used below: the source tree itself, the project
constitution (`.specify/memory/constitution.md`), and the spec-kit planning docs under
`specs/001-notes-qa/` (`research.md`, `design.md`, `data-model.md`), which record the
original decision-making process for this codebase's only shipped feature.

---

## 1. Architectural decisions

### 1.1 Decision: Zero-backend, fully client-side architecture

- **Decision**: No server component of any kind. Chunking, embedding, vector search, and
  answer generation all execute inside the browser tab; the deployed artifact is a static
  bundle.
- **Context**: The project is explicitly scoped as a personal, single-user "scratch pad
  Q&A" tool, not a shared product (`docs/ARCHITECTURE.md` §1).
- **Rationale**: Codified directly as Principle I ("Zero-Backend, Static-Only") of the
  constitution: "any feature that requires a server is out of scope by definition."
  Eliminates hosting cost, auth, and multi-tenancy concerns entirely rather than deferring
  them.
- **Trade-offs**: Gains zero operating cost/maintenance and structural privacy (nothing to
  breach because nothing is transmitted). Gives up any possibility of cross-device sync,
  shared notebooks, or server-side heavy lifting (e.g., a bigger, non-quantized LLM) —
  the browser's own compute/memory ceiling is the app's ceiling.
- **Alternatives considered**: None visible in the shipped code; `research.md` and the
  constitution treat this as a non-negotiable starting constraint rather than one option
  among several that was evaluated in-repo.
- **Consequences**: Every future feature must fit inside "runs in one browser tab, no
  network calls except anonymous model-weight GETs." A feature requiring persistence
  across devices, multi-user collaboration, or a bigger model than WebGPU/WASM can run
  locally would require a constitution amendment (constitution, "Development Workflow"
  section), not just a code change.
- **Evidence**: `.specify/memory/constitution.md:24-31` (Principle I); no `server/`,
  `api/`, or backend framework anywhere in `package.json`; `vite.config.ts:12`
  (`base: '/rag-doc-toolkit/'` — GitHub Pages static hosting path); no `fetch`/HTTP client
  wrapper in `src/` other than what the two ML libraries do internally.

### 1.2 Decision: Client-side ML via two specialized runtimes (Transformers.js + WebLLM)

- **Decision**: Split embedding inference and generation inference across two different
  in-browser ML runtimes rather than using one library for both.
- **Context**: Both semantic search (embeddings) and grounded answer generation (LLM
  completion) must run without a server.
- **Rationale**: `specs/001-notes-qa/research.md` ("Embedding model & runtime") states
  explicitly: "WebLLM doesn't specialize in embedding models the way Transformers.js does;
  splitting the two libraries by their respective strength is simpler than forcing one
  library to do both." Transformers.js's WASM backend also means embeddings keep working
  even in edge cases where WebGPU initialization is slow or degraded, since only
  generation strictly requires WebGPU.
- **Trade-offs**: Gains best-of-breed inference per task and a graceful compatibility
  boundary (WASM embeddings work broadly; WebGPU generation is the one hard requirement).
  Gives up a single unified ML dependency — two separate model-loading lifecycles,
  singleton patterns, and progress-callback shapes to maintain (`src/lib/embeddings.ts`
  and `src/lib/llm.ts` duplicate the "singleton + memoized loadPromise" pattern rather than
  sharing an abstraction).
- **Alternatives considered**: `research.md` explicitly records rejecting "WebLLM for
  embeddings too" and "Transformers.js-only generation (WASM)" — the latter for quality
  reasons ("quality too low per the framework comparison").
- **Consequences**: Any change to either runtime's load/init API shape requires touching
  only its owning module, but the un-shared duplication (see 3.7 below) means fixes to one
  loader's behavior (e.g., adding retry logic) do not automatically apply to the other.
- **Evidence**: `src/lib/embeddings.ts:1,14` (`@huggingface/transformers`, `pipeline(...)`);
  `src/lib/llm.ts:1,23` (`@mlc-ai/web-llm`, `CreateMLCEngine(...)`);
  `specs/001-notes-qa/research.md:6-33`.

### 1.3 Decision: Hard relevance gate before invoking the LLM ("Honest Retrieval")

- **Decision**: Compute cosine similarity between the question and all stored chunks; if
  the top score is below a fixed threshold, return a `'no-match'` result **without ever
  calling the language model**, rather than letting the model attempt an answer.
- **Context**: Small, local, quantized LLMs (like the 1B-parameter model used here) are
  easy to steer into confident-sounding hallucination when given weak or irrelevant
  context.
- **Rationale**: Constitution Principle IV, explicitly marked **NON-NEGOTIABLE**: "a
  visible 'I don't know' is more useful than a fabricated answer." `research.md`
  additionally notes that asking the LLM to self-assess its own confidence was rejected
  because "small models do unreliably" at that self-assessment — a static similarity
  threshold is simpler and more predictable than model-based confidence scoring.
- **Trade-offs**: Gains predictability and a hard guarantee against fabricated answers for
  clearly out-of-scope questions. Gives up recall at the margin — a single global
  threshold cannot distinguish "genuinely irrelevant" from "relevant but oddly phrased,"
  and any single scalar cutoff will misclassify some borderline questions in both
  directions.
- **Alternatives considered**: "Asking the LLM itself to judge relevance" — explicitly
  rejected in `research.md` ("Retrieval & the 'honest no-answer' gate") for added latency
  and unreliability of small-model self-assessment.
- **Consequences**: Any change to the embedding model, chunk size, or typical question
  phrasing style invalidates the threshold's calibration (see §4 and §5 below) — this gate
  is the single most "tunable" piece of business logic in the app and is not test-covered
  for its numeric correctness, only for its control-flow behavior (see 3.4).
- **Evidence**: `src/lib/llm.ts:6-13,84-87` (`RELEVANCE_THRESHOLD = 0.15`, the early-return
  in `generateAnswer`); `.specify/memory/constitution.md:51-58` (Principle IV);
  `specs/001-notes-qa/research.md:49-84` ("Retrieval & the 'honest no-answer' gate",
  including the full calibration table).

```mermaid
flowchart TD
    Q["Question embedded + top-K search"] --> S{"top retrieved score\n>= RELEVANCE_THRESHOLD (0.15)?"}
    S -- "No" --> NM["status: 'no-match'\nLLM never invoked\n'no relevant notes found' shown"]
    S -- "Yes" --> GEN["buildPrompt() with numbered context\nengine.chat.completions.create(stream:true)"]
    GEN --> ANS["status: 'answered'\nstreamed to UI + sources shown"]
```

### 1.4 Decision: Linear in-memory vector store, no ANN index, no external DB

- **Decision**: A single module-level `Chunk[]` array (`src/lib/vectorStore.ts:5`); search
  is an `O(n)` linear scan computing dot-product similarity against every stored chunk.
- **Context**: Retrieval needs to rank chunks by similarity to a question at
  personal-notes scale.
- **Rationale**: `research.md` ("Vector store"): "At personal-notes scale (realistically
  well under a few thousand chunks per session), a linear scan is fast enough that an
  approximate-nearest-neighbor index would be unjustified complexity" — directly citing
  constitution Principle V (Simplicity & Learning Over Robustness).
- **Trade-offs**: Gains a trivially simple, dependency-free, easy-to-read implementation
  (`vectorStore.ts` is 51 lines total) with correct/exact (not approximate) results. Gives
  up scalability past low-thousands of chunks — there is no indexing, no persistence, and
  no incremental update strategy; every `search()` call re-scans the entire store.
- **Alternatives considered**: `research.md` explicitly records rejecting "A JS ANN library
  (e.g., hnswlib-wasm)... as premature optimization for this scale," and an external vector
  database is ruled out entirely by Principle I (no backend to host one against).
- **Consequences**: If the app's scope ever grows to "large personal knowledge base" (tens
  of thousands of chunks) rather than "scratch pad of pasted notes," this data structure
  would need to be replaced, not merely tuned — there is no incremental path from linear
  scan to ANN indexing already built into the code (e.g., no abstraction boundary hiding
  the storage strategy from callers beyond the four exported functions).
- **Evidence**: `src/lib/vectorStore.ts:1-51` (entire file); `specs/001-notes-qa/research.md:86-98`.

### 1.5 Decision: Session-ephemeral notes, cached models

- **Decision**: Ingested note content lives only in the in-memory `store` array and
  `documents`/`turns` React state — nothing is written to `localStorage`, `IndexedDB`, or
  any other persistence layer. Model *weights*, by contrast, are cached automatically by
  the underlying ML libraries via the Cache API.
- **Context**: Two very different data lifecycles exist in this app: user note content
  (small, sensitive, session-scoped) and multi-hundred-megabyte model binaries (large,
  non-sensitive, worth caching aggressively).
- **Rationale**: Constitution Principle III: notes match "the confirmed usage pattern
  (paste-and-ask, not a note archive)" while cached models keep "the app fast after the
  first visit." Reusing each library's built-in caching (rather than writing a custom
  IndexedDB layer) is itself a Principle V (Simplicity) decision — `research.md` ("Model
  weight caching") states plainly: "writing custom caching would violate the Simplicity
  principle for no benefit."
- **Trade-offs**: Gains zero persistence-layer code to write, test, or secure, and a clean
  privacy story (closing the tab discards all note content). Gives up "resume where I left
  off" — a closed or reloaded tab loses all ingested documents and chat history with no
  warning or confirmation prompt.
- **Alternatives considered**: The constitution itself flags that "optional local
  persistence... MAY be added later as a convenience but is never required" — so
  persistence was considered and deliberately deferred, not overlooked.
- **Consequences**: Any future "save my notes across sessions" feature is additive and
  optional per the constitution's own wording, but as of this codebase there is no
  `clear session` UI affordance either — `vectorStore.clear()` is exported but never called
  from any component (see 5.3).
- **Evidence**: `.specify/memory/constitution.md:41-49` (Principle III);
  `specs/001-notes-qa/research.md:100-109` ("Model weight caching"); no `localStorage`/
  `sessionStorage`/`indexedDB` reference anywhere under `src/` (confirmed via `docs/FLOW.md`
  §3, "Session/cookie state").

### 1.6 Decision: Paragraph/sentence-aware chunking with word-overlap, not fixed-size windows

- **Decision**: `chunkText` (`src/lib/chunking.ts:157-195`) splits on blank-line paragraph
  boundaries first, only falling back to sentence-level packing for paragraphs that alone
  exceed the word budget, and carries a 20-word trailing overlap forward into the next
  chunk.
- **Context**: Naive fixed-character-count chunking risks severing sentences and ideas
  mid-thought, which degrades both embedding quality and the coherence of retrieved
  context shown to the LLM.
- **Rationale**: `research.md` ("Chunking strategy"): "Splitting on paragraph boundaries...
  avoids severing ideas mid-thought... Overlap reduces the chance a fact is stranded at a
  chunk boundary and missed by retrieval."
- **Trade-offs**: Gains semantically coherent chunks and reduced boundary-loss of facts.
  Gives up chunk-size uniformity (`packSentences` produces variable-sized chunks) and adds
  bookkeeping complexity — offset tracking has a known subtlety when overlap prefixes are
  involved (see §5.2).
- **Alternatives considered**: `research.md` explicitly records "Fixed-character-count
  chunking — rejected as the simplest option but the one most likely to break sentences
  awkwardly."
- **Consequences**: `MAX_CHUNK_WORDS` (220), `OVERLAP_WORDS` (20), and `MIN_CHUNK_WORDS` (5)
  are hand-tuned constants coupled to the chosen embedding model's effective context
  window; changing the embedding model should be paired with re-validating these
  (`docs/ARCHITECTURE.md` §8 makes the same point about `RELEVANCE_THRESHOLD`).
- **Evidence**: `src/lib/chunking.ts:3-5` (constants), `:106-125` (`buildUnits`), `:157-195`
  (`chunkText` overlap logic); `specs/001-notes-qa/research.md:35-47`.

### 1.7 Decision: No client-side runtime validation layer (types are compile-time only)

- **Decision**: `src/types.ts` defines plain TypeScript interfaces with no accompanying
  runtime schema (no Zod, io-ts, or hand-written validators) anywhere in the codebase.
- **Context**: The app accepts two forms of "untrusted" input: pasted text and uploaded
  `.txt`/`.md` files, both ultimately just strings.
- **Rationale**: Possible rationale: for a single-user tool where the only "untrusted"
  input is the user's own files on their own machine, runtime shape validation guards
  against a threat model (malicious/malformed external input) that doesn't really exist —
  consistent with Principle V's framing ("no error handling for scenarios that cannot occur
  for a single personal user on their own machine"). Evidence: `docs/ARCHITECTURE.md`
  §3 explicitly notes this is "consistent with the 'Simplicity' principle for a single-user
  tool with no untrusted external input beyond the user's own files," and no dependency
  such as `zod` appears in `package.json`.
- **Trade-offs**: Gains a smaller dependency footprint and less boilerplate. Gives up any
  defense against a malformed/unexpected file (e.g., a binary file selected despite the
  `.txt,.md` `accept` filter, which is a client-side hint only, not an enforced
  constraint — see `src/components/NotesInput.tsx:81`).
- **Alternatives considered**: Not evidenced in code; inferred only from the absence of any
  validation dependency or pattern.
- **Consequences**: If this app ever accepted content from a source that could be
  adversarial (e.g., a shared/multi-user mode), this decision would need to be revisited
  first.
- **Evidence**: `src/types.ts:1-85` (whole file, plain interfaces); `package.json:12-26`
  (no validation library); `src/components/NotesInput.tsx:81` (`accept=".txt,.md"` — UI
  hint, not enforced on read).

### 1.8 Decision: "Dumb" presentational components, orchestration centralized in `App.tsx`

- **Decision**: No component under `src/components/` imports from `src/lib`; all pipeline
  calls (`chunkText`, `embedChunks`, `search`, `generateAnswer`, etc.) happen exclusively in
  `App.tsx`, which passes data down via props and receives events back via callbacks.
- **Context**: The app has a non-trivial async pipeline (chunk → embed → store; embed
  question → search → generate → stream) that needs to be driven from UI events.
- **Rationale**: Possible rationale: keeps components testable/reasoned-about independent
  of the ML pipeline, and keeps the pipeline itself framework-agnostic (`src/lib/*.ts` has
  zero React imports — see 3.1). Evidence: `docs/ARCHITECTURE.md` §3 states this
  explicitly — "This keeps the components 'dumb' and the pipeline logic centralized and
  testable independent of React" — and `src/lib/*.ts` files import only from `../types`
  and their respective ML library, never from `react` or `src/components`.
- **Trade-offs**: Gains a single, traceable place (`App.tsx`) to read the entire
  control flow, and pipeline logic that could in principle be reused outside React. Gives
  up component-level co-location of data-fetching logic — `App.tsx` (184 lines) is the
  single largest and most tightly coupled file in `src/`, and every new pipeline step
  necessarily grows this one file rather than being distributable across smaller owners.
- **Alternatives considered**: Not evidenced directly in code, but the absence of any
  custom hooks (no `useXxx.ts` files) or a Context/Provider pattern suggests hooks-based
  encapsulation was not adopted, likely for the same simplicity reasons as 1.7.
- **Consequences**: Future features that add pipeline steps will keep growing `App.tsx`
  unless a refactor introduces custom hooks; there is currently no seam for testing
  `App.tsx`'s orchestration logic in isolation (confirmed — `docs/ARCHITECTURE.md` §3: "no
  tests for React components, `App.tsx`'s orchestration").
- **Evidence**: `src/App.tsx:1-184` (whole file); `src/components/*.tsx` (no `src/lib`
  imports in any component file).

---

## 2. Technology choices

| Technology | Likely reason chosen over alternatives | Problem solved | Evidence of alternatives tried |
|---|---|---|---|
| **TypeScript** (`^5.6.3`, `strict: true`) | Compile-time contract checking across a multi-module pipeline (chunking → embedding → store → generation → UI) without adding a runtime validation dependency (see 1.7) | Catches shape mismatches (e.g., a `Chunk` missing `embedding`) at build time | None found; TS is used from the project's inception per `specs/001-notes-qa/plan.md`-derived structure |
| **React 18** (function components only) | Ubiquitous, minimal-ceremony choice for a single-page app; no SSR/meta-framework needed given static-only deployment (Principle I) | UI rendering/composition without hand-rolled DOM diffing | `research.md` ("State management") records rejecting Redux/Zustand as "unnecessary for this scope" — no state-library alternative was adopted |
| **Vite** (`^5.4.10`) | Fast dev iteration and a simple static-output build that matches "ship a static bundle" (Principle I); pairs natively with Vitest for a single toolchain | Dev server + production bundling + test runner in one config | None found; no CRA/webpack artifacts remain |
| **@huggingface/transformers** (`^3.0.0`, Transformers.js) | Runs `Xenova/all-MiniLM-L6-v2` via WASM entirely client-side; doesn't require WebGPU, so embeddings stay usable even where generation can't run (see 1.2) | In-browser embedding inference with no server round-trip | `research.md`: WebLLM-for-embeddings rejected — "WebLLM doesn't specialize in embedding models the way Transformers.js does" |
| **@mlc-ai/web-llm** (`^0.2.75`, WebLLM) | Prebuilt, quantized chat models give "materially better answer quality in-browser than WASM-only generation" (`research.md`) | In-browser LLM generation over WebGPU, no server-hosted inference endpoint | `research.md`: "Transformers.js-only generation (WASM) — rejected, quality too low"; a larger 3B+ WebLLM model rejected as the *default* to keep first-load time reasonable, with `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` recorded as a documented fallback if 1B quality proves too weak |
| **@fontsource/jetbrains-mono** (`^5.1.0`) | Self-hosted webfont keeps the app fully offline-capable after first load (no external font CDN dependency), matching Principle I and the "Terminal Focus" design system | Consistent monospace typography without a runtime CDN dependency | `specs/001-notes-qa/design.md:57-59`: explicitly "not a CDN link, so the app stays fully offline-capable per constitution Principle I" — i.e., a CDN `<link>` was the implicit alternative rejected |
| **Vitest** (`^2.1.4`) | Native Vite integration (shared config/transform pipeline), avoids a separate Jest config/toolchain | Unit test runner for the pure-function `src/lib` modules | None found; `test:` config lives inline in `vite.config.ts` rather than a separate file, reinforcing the "one toolchain" choice |
| **No CSS-in-JS / no CSS Modules** | Inline `style={{ ... 'var(--token)' }}` objects referencing a single global `tokens.css` file are sufficient for a small, single-designer-system app | Consistent theming without adding a styling library | None found; `docs/ARCHITECTURE.md` §3 confirms "no CSS modules/styled-components" |
| **No state-management library** | App state is small and page-local (`research.md`, "State management") | Component/app state via `useState` alone | Redux, Zustand explicitly recorded as rejected in `research.md` |

No backend framework, database, ORM, HTTP client, authentication library, analytics SDK,
or error-tracking SDK appears anywhere in the dependency tree — this absence is
intentional and constitutionally mandated (`docs/ARCHITECTURE.md` §4).

---

## 3. Code organization and patterns

### 3.1 Pattern: Framework-agnostic `lib/` functions, zero React coupling

**Description**: Every module under `src/lib/` exports plain functions operating on plain
data (`Chunk`, `ScoredChunk`, `Float32Array`) with no import of `react` and no JSX. Modules
communicate only through `src/types.ts` shapes.

**Example**: `src/lib/vectorStore.ts:1` imports only `../types`; `src/lib/chunking.ts:1`
likewise. Contrast with `src/App.tsx:8-11`, which is the only file importing from both
`src/components` and `src/lib`.

**When/why used**: Keeps the RAG pipeline independently testable (see `tests/unit/`, which
tests `chunking.ts`, `vectorStore.ts`, and `llm.ts` with zero React/DOM dependency) and
reusable outside a React context in principle.

### 3.2 Pattern: Module-level singleton + memoized load promise for ML runtimes

**Description**: Both `embeddings.ts` and `llm.ts` hold a module-scoped mutable handle
(`embedder`/`engine`) plus a `loadPromise` that memoizes an in-flight or completed load, so
repeated `loadXModel()` calls are safe/cheap no-ops.

**Example**:
```ts
// src/lib/embeddings.ts:6-25
let embedder: FeatureExtractionPipeline | null = null;
let loadPromise: Promise<void> | null = null;

export function loadEmbeddingModel(onProgress?: (pct: number) => void): Promise<void> {
  if (embedder) return Promise.resolve();
  if (loadPromise) return loadPromise;
  loadPromise = pipeline(...).then((pipe) => { embedder = pipe; });
  return loadPromise;
}
```
The identical shape recurs in `src/lib/llm.ts:15-30`.

**When/why used**: Guards against redundant multi-hundred-megabyte downloads if a caller
(or React `StrictMode`'s double-invoke in dev) triggers the load function more than once.
This pattern is duplicated rather than shared via a helper — a minor DRY violation (see
§3.7).

### 3.3 Pattern: "Not loaded" guard via thrown `Error`, not a typed error/result

**Description**: Both `embedText()` and `generateAnswer()` throw a plain `new Error(...)`
with a descriptive message if called before their respective model has finished loading,
rather than returning a typed `Result<T, E>` or a custom error class.

**Example**: `src/lib/embeddings.ts:29-31` — `throw new Error('Embedding model not loaded
— call loadEmbeddingModel() first.')`; `src/lib/llm.ts:89-91` — same pattern, different
message.

**When/why used**: A defensive backstop against out-of-order calls, not something the
happy path relies on — the UI's own `disabled` props (`queryDisabled`,
`NotesInput`'s `disabled`) are the actual mechanism preventing this in normal use
(`docs/FLOW.md` §4.1). This is the **only** error-handling convention in the entire `src/`
tree — there is no custom `Error` subclass hierarchy and no error-code scheme.

### 3.4 Pattern: "No-match" is data, not an exception

**Description**: A low-relevance retrieval result is modeled as a normal, successfully
resolved value (`{status: 'no-match', text: '', sourceChunkIds: []}`), never as a thrown
error, and flows through the same state-update path as a successful answer.

**Example**: `src/lib/llm.ts:84-87`; rendered explicitly in
`src/components/ChatMessage.tsx:34-35` ("no relevant notes found for that question").

**When/why used**: This is the direct implementation of the Honest Retrieval principle
(1.3) — the distinction between "the system failed" and "the system correctly determined
it has nothing to say" is treated as a first-class type-level distinction (`AnswerStatus`
in `src/types.ts:56`), not conflated with error handling.

### 3.5 Pattern: Naming conventions

**Description**:
- Files: `PascalCase.tsx` for components (`ChatMessage.tsx`), `camelCase.ts` for
  lib/pipeline modules (`vectorStore.ts`) and types (`types.ts`).
- Functions: verb-first for actions/mutators (`chunkText`, `embedChunks`, `addChunks`,
  `generateAnswer`), `handleX` prefix for component-owned event handlers passed as props
  in `App.tsx` (`handleProcessPaste`, `handleUploadFiles`, `handleAskQuestion`), `onX`
  prefix for callback props themselves (`onProcessPaste`, `onSubmit`, `onToken`).
- Booleans/state: `xDone`/`xProgress` pairs for async load state
  (`embeddingDone`/`embeddingProgress`, `generationDone`/`generationProgress`).
- Constants: `SCREAMING_SNAKE_CASE` module-level tunables (`MAX_CHUNK_WORDS`,
  `OVERLAP_WORDS`, `MIN_CHUNK_WORDS`, `RELEVANCE_THRESHOLD`, `DEFAULT_K`, `MODEL_ID`).

**Example**: `src/lib/chunking.ts:3-5`; `src/App.tsx:85,96,110` (`handle*` functions);
`src/components/NotesInput.tsx:14-15` (`onProcessPaste`/`onUploadFiles` prop names).

**When/why used**: Consistently applied across the whole codebase; makes the
load/progress/done trio and the handle/on callback pairing immediately recognizable
without needing to trace prop-drilling by hand.

### 3.6 Pattern: Denormalized display fields to avoid joins in a "no-DB" system

**Description**: `Chunk.sourceLabel` duplicates the owning `DocumentSummary.label` on
every chunk, rather than requiring `SourceList` to look up the parent document by
`Chunk.noteId`.

**Example**: `src/types.ts:25-33` (`Chunk.sourceLabel`); consumed directly in
`src/components/SourceList.tsx:39` (`({chunk.sourceLabel})`) with no lookup step.

**When/why used**: Possible rationale: since there is no query/join layer (no DB, just an
array), denormalizing avoids writing a lookup helper for a value that's cheap to duplicate
and never mutates after creation. Evidence: `docs/FLOW.md` §2 explicitly calls this out —
"denormalized for display in `SourceList` without a join."

### 3.7 Anti-pattern / minor inconsistency worth flagging: duplicated loader boilerplate

**Description**: The singleton+memoized-promise pattern (3.2) and the "not loaded" guard
(3.3) are hand-duplicated between `embeddings.ts` and `llm.ts` rather than factored into a
shared helper (e.g., a generic `createLazyLoader<T>()`).

**Example**: Compare `src/lib/embeddings.ts:6-25` to `src/lib/llm.ts:15-30` — structurally
identical, different variable/type names.

**When/why present**: Two modules is a small enough duplication surface that factoring it
out would arguably violate the Simplicity principle (an abstraction used only twice); this
is a defensible, not clearly wrong, choice, but would be worth extracting if a third ML
runtime were ever added.

### 3.8 Testing conventions

**Description**: Vitest, `environment: 'node'` (no jsdom/browser environment configured),
covering only the pure/deterministic `src/lib` logic — `chunking.ts` (boundary/overlap
behavior), `vectorStore.ts` (ranking/k-limit/embedding-skip/clear), and `llm.ts`'s
relevance gate specifically (not full generation, which requires a live WebGPU engine).
Test files mirror source file names 1:1 (`chunking.ts` → `chunking.test.ts`) under
`tests/unit/`, a separate top-level directory rather than co-located `__tests__`/`.test.ts`
siblings.

**Example**: `tests/unit/llm.test.ts:36-42` deliberately asserts the gate "fails fast" with
a `/not loaded/` rejection when crossed without a loaded model — testing control flow
(the gate short-circuits before touching WebLLM) rather than mocking the engine.

**When/why used**: No React component tests, no `App.tsx` orchestration tests, no
`embeddings.ts` tests exist — all three require either a browser/WebGPU environment or a
live multi-hundred-megabyte model download, explicitly out of scope for this unit suite
per `docs/ARCHITECTURE.md` §3.

---

## 4. Constraint-driven decisions

### 4.1 Performance constraint: sequential (not parallel) chunk embedding and file ingestion

`embedChunks` (`src/lib/embeddings.ts:37-44`) awaits `embedText` one chunk at a time in a
`for` loop rather than batching or `Promise.all`-ing; `App.handleUploadFiles`
(`src/App.tsx:96-100`) likewise processes multiple uploaded files strictly sequentially.
Possible rationale: the single in-memory `embedder` pipeline may not be safely
re-entrant/parallelizable across concurrent calls, and/or this is simply the
simplicity-over-throughput trade-off named in Principle V. Evidence: `docs/ARCHITECTURE.md`
§3 and `docs/FLOW.md` §4.2 both independently describe this as "a deliberate simplicity
tradeoff... rather than a performance-optimized batch call," and no comment in the code
explains a technical reason it *couldn't* be parallelized — so this reads as a choice, not
a forced constraint, but its downstream effect (slow multi-file uploads) is a real,
observable performance characteristic.

### 4.2 Performance constraint: top-K retrieval limit (`DEFAULT_K = 4`)

`search()` (`src/lib/vectorStore.ts:3,35`) always returns at most 4 chunks. Possible
rationale: bounds the prompt size handed to the (relatively small, 1B-parameter) local LLM,
keeping generation latency and context-window usage predictable regardless of how many
notes have been ingested. No comment documents this specific number's derivation the way
`RELEVANCE_THRESHOLD`'s is documented in `research.md`, so it appears to be an
unvalidated default rather than an empirically tuned constant.

### 4.3 Compatibility constraint: WebGPU requirement gates the generation half of the app

`CreateMLCEngine` (`src/lib/llm.ts:23`) requires a WebGPU-capable browser (current
Chrome/Edge); there is no WASM-only generation fallback path in the code, even though
`research.md` records that a WASM-only alternative was evaluated and rejected purely for
quality reasons — meaning browsers without WebGPU cannot use the generation feature at all,
by design, not by omission. Embeddings (WASM-based) remain usable regardless (1.2).
**Evidence**: `docs/ARCHITECTURE.md` §1, §7 ("The one hard external requirement is a
WebGPU-capable browser... for the generation step").

### 4.4 Compatibility constraint: `.txt`/`.md`-only file input, not enforced beyond the picker

`NotesInput`'s file `<input accept=".txt,.md">` (`src/components/NotesInput.tsx:78-85`)
restricts the file picker's default filter, but nothing in `handleFileChange` or
`addDocument` validates the actual file content/MIME type after selection — a user could
still select an arbitrary file via "all files" in some OS file dialogs, and it would be
read as text via `file.text()` with no rejection. This is consistent with the "no
validation layer" decision (1.7) but is worth flagging as a soft, UI-only constraint rather
than an enforced one.

### 4.5 Operational constraint: GitHub Pages subpath hosting

`vite.config.ts:12` sets `base: '/rag-doc-toolkit/'`, a project-site-specific asset-path
prefix required for correct asset resolution when served from
`https://<user>.github.io/rag-doc-toolkit/` rather than a custom domain root. This value is
hardcoded rather than derived from an environment variable, meaning forking/renaming the
repo or moving to a custom domain requires a manual code edit to this one line.
**Evidence**: `vite.config.ts:10-12`; `docs/ARCHITECTURE.md` §4 (technology stack table entry
for Vite) and §6.

### 4.6 Regulatory/privacy constraint: structural data non-transmission

No note text, question text, embeddings, or generated answers are ever sent over the
network — the only outbound requests anywhere in `src/` are the two anonymous, unauthenticated
model-weight downloads. This is not a logging-redaction or masking strategy (the kind of
"regulatory constraint" seen in typical SaaS products) but a stronger, structural guarantee:
there is no code path capable of transmitting user content at all, since no HTTP
client/fetch wrapper for user data exists anywhere in the source. **Evidence**: constitution
Principle II (`.specify/memory/constitution.md:33-39`); `docs/FLOW.md` §6 ("No user data...
ever leaves the browser").

---

## 5. Known trade-offs and technical debt

### 5.1 No error handling anywhere in `src/` — the single largest reliability gap

There is **no `try`/`catch`/`.catch(` anywhere under `src/`**. Every async chain in the
app — the model-bootstrap effect, `addDocument` (paste/upload ingestion), and
`handleAskQuestion` (including the token-streaming loop) — propagates failures as
unhandled promise rejections with no user-facing error state, no retry affordance, and no
logging beyond the browser devtools' default unhandled-rejection output.

Concretely, per failure site:
- **Model bootstrap** (`src/App.tsx:43-53`): if either `loadEmbeddingModel()` or
  `loadGenerationModel()` rejects (network failure, unsupported browser/no WebGPU, CORS),
  `embeddingDone`/`generationDone` never flip to `true` and `ModelLoader` appears
  permanently stuck at its last-known percentage.
- **Note ingestion** (`src/App.tsx:70-100`): a rejected `embedChunks`/`addDocument` call
  leaves `documents` state unchanged, and for multi-file uploads silently aborts all
  subsequent files in the loop with no indication to the user of which file failed or why.
- **Question answering** (`src/App.tsx:110-150`): a rejected `generateAnswer`/stream error
  leaves the just-appended `'streaming'` placeholder `Turn` permanently in that state — a
  blinking cursor that never resolves, with no error message ever shown.

**Apparent reason**: an explicit, acknowledged simplification rather than an oversight —
consistent with Principle V ("no error handling for scenarios that cannot occur for a
single personal user"), though network failures and unsupported browsers plainly *can*
occur even for a single personal user, so this is better read as "not yet built" than
"correctly out of scope." Both `docs/ARCHITECTURE.md` §8 and `docs/FLOW.md` §5 flag this
independently and in detail.

**What a proper fix would involve**: wrapping the bootstrap effect, `addDocument`, and
`handleAskQuestion` in `try/catch`, adding an explicit error state (e.g., a discriminated
union alongside `AnswerStatus`, or a top-level `bootstrapError: string | null`) that
`ModelLoader`/`ChatMessage`/`NotesInput` can render, and deciding on a retry UX (e.g., a
"retry" button rather than requiring a full page reload).

**Severity**: high-visibility (every failure mode in the app funnels through this gap) but
low-likelihood in the tool's actual single-user, own-machine, modern-browser usage pattern
— which is presumably why it has been accepted as-is through the current version.

**Evidence**: confirmed by direct search — no `try`, `catch`, or `.catch(` token exists in
any file under `src/` (a naive substring grep for "try" matches only the word "en**try**"
in `src/main.tsx`'s doc comment, not an actual `try` block); `docs/ARCHITECTURE.md:404-414`;
`docs/FLOW.md:502-576` (full "Error and exception flows" section, including a dedicated
Mermaid diagram of this exact gap).

```mermaid
flowchart TD
    A["Async call in App.tsx\n(bootstrap effect / addDocument / handleAskQuestion)"] --> B{"Promise rejects?"}
    B -- No --> C["Normal state update"]
    B -- Yes --> D["No try/catch anywhere in src/\nrejection propagates unhandled"]
    D --> E["Browser default: unhandled promise rejection\nlogged to devtools console only"]
    E --> F["UI left stuck in last-known state:\nModelLoader stalled % / documents unchanged /\nturn stuck 'streaming' forever"]
    F --> G["No user-facing error message, no retry, no error boundary"]
```

### 5.2 Chunk offset bookkeeping is inconsistent for chunks carrying an overlap prefix

`chunkText`'s `flush()` closure (`src/lib/chunking.ts:166-178`) prepends `overlapPrefix`
text into a chunk's `text` field, but the chunk's recorded `startOffset`/`endOffset` still
point only at the non-overlapping unit boundaries. As a result, for any chunk that carries
an overlap prefix, `chunk.text.length !== chunk.endOffset - chunk.startOffset`.

**Apparent reason**: offsets were only ever needed for chunk identity/ordering, not for
slicing back into the original raw text, so this mismatch was not treated as a bug.

**Known edge case this creates**: any future feature that assumes `text` and
`[startOffset, endOffset)` are interchangeable (e.g., "click a source chunk to jump to its
location in the original pasted note" and highlight the exact span) would silently
highlight the wrong span for any chunk after the first in a multi-chunk document.

**What a proper fix would involve**: either (a) extending `startOffset` backward to cover
the overlap-prefix source text as well, if it's contiguous, or (b) storing the
non-overlapping and overlap-prefix portions as separate fields so both use cases (identity
vs. exact-substring reconstruction) can be served correctly.

**Evidence**: `src/lib/chunking.ts:166-178`; `docs/ARCHITECTURE.md:430-446`; not covered by
`tests/unit/chunking.test.ts`, which asserts chunk boundaries and content but not the
offset/overlap-prefix interaction specifically.

### 5.3 `vectorStore.clear()` is exported but unreachable from the UI

`clear()` (`src/lib/vectorStore.ts:43-45`) exists and is exercised by
`tests/unit/vectorStore.test.ts`, but no component or handler in `src/App.tsx` or
`src/components/` ever calls it — there is no "clear session"/"start over" button anywhere
in the UI. The only way to reset app state is a full page reload.

**Apparent reason**: likely simply not yet built — a natural companion feature to
session-ephemeral notes (1.5) that wasn't in scope for the shipped feature
(`specs/001-notes-qa/`).

**What completing it would involve**: a UI affordance (e.g., a button in `Header` or
`NotesInput`) wired to call `clear()` plus resetting `App`'s `documents` and `turns` state
together, since none of the three are currently kept in sync by any single function.

**Evidence**: `src/lib/vectorStore.ts:43-45`; no call site for `clear` found outside
`tests/unit/vectorStore.test.ts`; `docs/FLOW.md:334` ("exported but not currently called
from any UI path").

### 5.4 Unvalidated/undocumented magic numbers beyond the one that is documented

`RELEVANCE_THRESHOLD` (0.15) has a fully documented empirical calibration history in
`specs/001-notes-qa/research.md`. By contrast, `DEFAULT_K = 4`
(`src/lib/vectorStore.ts:3`), `MAX_CHUNK_WORDS = 220`, `OVERLAP_WORDS = 20`, and
`MIN_CHUNK_WORDS = 5` (`src/lib/chunking.ts:3-5`) have no equivalent recorded rationale or
sensitivity analysis — `research.md`'s "Chunking strategy" section gives only a loose
target range ("~150–250 words and ~20-word overlap"), and the exact chosen values (220/20/5)
aren't individually justified anywhere in the repo.

**Known risk**: as flagged in `docs/ARCHITECTURE.md` §8, changing the embedding model or
these chunking constants could silently invalidate `RELEVANCE_THRESHOLD`'s calibration,
compounding this gap — the constants most likely to need re-tuning together are the least
documented as a set.

**What a proper fix would involve**: recording the same kind of before/after evidence
table used for `RELEVANCE_THRESHOLD` if these constants are ever changed, and ideally a
regression test that pins expected chunk counts/boundaries for a realistic note sample so
future changes to these constants are a conscious, visible diff rather than a silent one.

**Evidence**: `src/lib/chunking.ts:3-5`; `src/lib/vectorStore.ts:3`;
`specs/001-notes-qa/research.md:35-47` (loose range only, no table).

### 5.5 `App.tsx` streaming state updates are `O(turns × tokens)`

`handleAskQuestion` performs a full `prev.map(...)` scan over the entire turn history on
every streamed token (`src/App.tsx:129-136`), not just the active turn. This is by design
acceptable at personal-notes/single-session scale (a handful to dozens of turns, tens to
low-hundreds of tokens per answer) but is the one place in the codebase doing React state
updates inside a tight streaming loop, and is the kind of pattern that would need revisiting
if the app's scope grew to very long conversations.

**Apparent reason**: simplicity — keying the currently-streaming turn in separate state
from settled history would avoid the full-array scan but adds a second source of truth to
reconcile.

**Evidence**: `src/App.tsx:110-150`; `docs/ARCHITECTURE.md:448-459` (documents this exact
trade-off and the suggested fix).

### 5.6 No user-facing distinction between "model still downloading" and "model download failed"

Because of 5.1, a slow network and a permanently failed download are visually
indistinguishable in `ModelLoader` — both simply show a percentage that stops advancing.
This is a direct, compounding consequence of the missing error-handling layer rather than a
separate issue, but is worth calling out because it's the most visible manifestation a real
user is likely to hit (a large, ~900&nbsp;MB download is far more likely to be interrupted
than any other operation in the app).

**Evidence**: `src/components/ModelLoader.tsx:1-63` (renders only `progress`/`done`, no
`error` prop exists in `ModelLoaderProps`); `docs/ARCHITECTURE.md:374-379,392-397`.

### 5.7 No accessibility affordances beyond default HTML semantics (minor, unflagged elsewhere)

Interactive elements (`button`, `input`, `textarea`) use native HTML semantics, but there
are no `aria-live` regions for the streaming answer text or the "no relevant notes found"
state, and the blinking cursor (`.cursor-blink`) has no `prefers-reduced-motion` guard.
Possible rationale: out of scope for a personal single-user tool per Principle V, or simply
not yet considered — the code offers no evidence either way, so this is flagged as an open
question rather than a confirmed intentional trade-off.

**Evidence**: `src/components/ChatMessage.tsx:39` (`<span className="cursor-blink">`);
`src/styles/tokens.css` motion tokens (`--transition-fast`, `--transition-base`) with no
reduced-motion media query found in the stylesheet.

---

## Summary

This document intentionally reads as a companion to `docs/ARCHITECTURE.md` and
`docs/FLOW.md` rather than a restatement of them: those two documents describe *what
exists* and *how it behaves at runtime*; this document exists to make explicit *why* those
choices were made, what was traded away to make them, and where the codebase's honest
"still needs work" edges are — most centrally, the total absence of error handling in
`src/` (§5.1), which is the single decision most likely to surprise a future contributor
extending this codebase.
