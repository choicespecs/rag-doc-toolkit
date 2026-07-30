# Tasks: Ask Questions Over Your Own Notes

**Input**: Design documents from `/specs/001-notes-qa/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, design.md, quickstart.md

**Tests**: Lightweight unit tests are included for pure logic modules (chunking, vector
store, the relevance gate), per the Testing strategy in `plan.md`. ML output quality is
verified manually via `quickstart.md`, not by automated tests.

**Organization**: Tasks are grouped by user story (from `spec.md`) to enable independent
implementation and testing of each story.

## Path Conventions

Single Vite/React frontend project at the repository root, per `plan.md`'s Structure
Decision — `src/`, `tests/unit/` at repo root, no backend.

---

## Phase 1: Setup

**Purpose**: Project initialization

- [ ] T001 Create Vite + React + TypeScript project scaffold at the repo root per `plan.md` (`src/`, `tests/unit/`, `public/`, `index.html`, `vite.config.ts`, `tsconfig.json`, `package.json`)
- [ ] T002 Add runtime dependencies (`react`, `react-dom`, `@huggingface/transformers`, `@mlc-ai/web-llm`, `@fontsource/jetbrains-mono`) and dev dependencies (`vite`, `typescript`, `vitest`, `@types/react`, `@types/react-dom`) to `package.json`
- [ ] T003 [P] Configure `vite.config.ts` with a `base` path suitable for GitHub Pages project-page deployment
- [ ] T004 [P] Configure `npm run dev`, `build`, `preview`, and `test` scripts in `package.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core modules and shell that every user story is built on

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [ ] T005 [P] Define shared TypeScript types (`Note`, `Chunk`, `Question`, `Answer`) in `src/types.ts` per `data-model.md`
- [ ] T006 [P] Implement `chunkText()` paragraph/sentence-aware splitter in `src/lib/chunking.ts` per `contracts/lib-interfaces.md` and the chunking strategy in `research.md`
- [ ] T007 [P] Unit test paragraph-boundary splitting and short-chunk merging for `chunkText()` in `tests/unit/chunking.test.ts`
- [ ] T008 [P] Implement `loadEmbeddingModel` / `embedText` / `embedChunks` in `src/lib/embeddings.ts` using Transformers.js with `Xenova/all-MiniLM-L6-v2`
- [ ] T009 [P] Implement `addChunks` / `search` / `clear` (in-memory, cosine similarity) in `src/lib/vectorStore.ts`
- [ ] T010 [P] Unit test `search()` ranking order and `clear()` behavior in `tests/unit/vectorStore.test.ts`
- [ ] T011 Create the design tokens stylesheet `src/styles/tokens.css` from the CSS custom properties in `design.md`
- [ ] T012 [P] Import `@fontsource/jetbrains-mono` and scaffold `src/main.tsx` + `index.html`, wired to `tokens.css`

**Checkpoint**: Foundation ready — user story implementation can now begin

---

## Phase 3: User Story 1 - Ask a question about pasted notes (Priority: P1) 🎯 MVP

**Goal**: A user pastes/uploads notes, asks a question, and receives a synthesized
answer grounded in that text — the entire value proposition of the tool.

**Independent Test**: Paste a short block of text containing a specific fact, ask a
question depending on that fact, and confirm the returned answer reflects it (per
`quickstart.md` Scenario 1).

### Implementation for User Story 1

- [ ] T013 [P] [US1] Implement `components/Header.tsx` (app name + version tag) per `design.md`
- [ ] T014 [P] [US1] Implement `components/NotesInput.tsx` (paste textarea + file upload + "Embed" button + live chunk count), calling `chunkText` and `embedChunks`
- [ ] T015 [P] [US1] Implement `components/ModelLoader.tsx` terminal-log progress UI, driven by the `onProgress` callbacks of `loadEmbeddingModel` and `loadGenerationModel`
- [ ] T016 [US1] Implement `loadGenerationModel` / `generateAnswer` (including the `RELEVANCE_THRESHOLD` gate) in `src/lib/llm.ts` using WebLLM with `Llama-3.2-1B-Instruct-q4f16_1-MLC`, per `contracts/lib-interfaces.md` (depends on: T009)
- [ ] T017 [P] [US1] Unit test the `generateAnswer` threshold-gate branch (mocked model calls — assert it short-circuits to `no-match` without invoking generation below threshold) in `tests/unit/llm.test.ts` (depends on: T016)
- [ ] T018 [P] [US1] Implement `components/QueryInput.tsx` terminal-prompt-style input, including a disabled/not-ready state (FR-011)
- [ ] T019 [US1] Implement `components/ChatMessage.tsx` with `>`/`»` prefixes and character-by-character streamed rendering (depends on: T016)
- [ ] T020 [US1] Implement `components/ChatPanel.tsx` scrollable Q&A history composing `ChatMessage` (depends on: T019)
- [ ] T021 [US1] Implement `components/EmptyState.tsx` pre-notes placeholder text
- [ ] T022 [US1] Wire `App.tsx`: notes state → chunk/embed → vector store → question submit → `generateAnswer` → chat history, including the not-ready guard from FR-011 (depends on: T013, T014, T015, T017, T018, T020, T021)

**Checkpoint**: User Story 1 is fully functional and independently testable — the core ask/answer flow works end to end

---

## Phase 4: User Story 2 - Verify an answer via its source passages (Priority: P2)

**Goal**: Every answer is shown alongside the exact source passage(s) it was grounded
in, so the user can verify it rather than trusting it blindly.

**Independent Test**: Ask a question with a clear answer in the notes and confirm the
originating passage(s) are viewable in one action, without leaving the answer view (per
`quickstart.md` Scenario 2).

### Implementation for User Story 2

- [ ] T023 [P] [US2] Implement `components/SourceList.tsx` numbered source-snippet list with single-toggle reveal, per `design.md`
- [ ] T024 [US2] Wire `Answer.sourceChunkIds` from `generateAnswer` through `ChatMessage` into `SourceList` (depends on: T022, T023)

**Checkpoint**: User Stories 1 and 2 both work independently

---

## Phase 5: User Story 3 - Get an honest non-answer when nothing relevant exists (Priority: P3)

**Goal**: When a question has no support in the notes, the app states that clearly
instead of fabricating an answer.

**Independent Test**: Paste notes on one topic, ask about a completely unrelated topic,
and confirm the app states no relevant information was found with no fabricated answer
alongside it (per `quickstart.md` Scenario 3).

### Implementation for User Story 3

- [ ] T025 [US3] Add the distinct "no relevant notes found for that question" message styling (amber hint, per `design.md`'s empty/loading states) to `ChatMessage` for the `status === 'no-match'` case (depends on: T022)
- [ ] T026 [US3] Manually tune `RELEVANCE_THRESHOLD` in `src/lib/llm.ts` against `quickstart.md` Scenario 3 and record the chosen value and rationale in `research.md` (depends on: T016, T025)

**Checkpoint**: All three user stories are independently functional

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Deployment and final validation

- [ ] T027 [P] Add `.github/workflows/deploy.yml` building the Vite output and publishing it to GitHub Pages
- [ ] T028 [P] Add `README.md` with setup, dev, build, and deploy instructions
- [ ] T029 Run the full `quickstart.md` validation (all 4 scenarios) against `npm run build && npm run preview` static output
- [ ] T030 [P] Add a favicon and page title matching the Terminal Focus identity in `index.html`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories
- **User Story 1 (Phase 3)**: Depends on Foundational only
- **User Story 2 (Phase 4)**: Depends on Foundational + T022 (US1's integration point) — cannot be built before US1 exists, since it displays data US1 produces
- **User Story 3 (Phase 5)**: Depends on Foundational + T022 (US1's integration point) — same reason; independent of US2
- **Polish (Phase 6)**: Depends on all desired user stories being complete

### Within Each User Story

- Foundational modules (chunking, embeddings, vector store) before story-specific UI
- `lib/llm.ts` before any component that consumes `generateAnswer`
- Leaf components (`Header`, `NotesInput`, `ModelLoader`, `QueryInput`, `SourceList`) before the components/wiring that compose them (`ChatMessage`, `ChatPanel`, `App.tsx`)

### Parallel Opportunities

- All Setup tasks marked `[P]` (T003, T004) can run in parallel after T001-T002
- Within Foundational: T005, T006, T008, T009, T012 can run in parallel; T007 depends on T006, T010 depends on T009
- Within US1: T013, T014, T015, T018 can run in parallel; T017 depends on T016
- US2 (Phase 4) and US3 (Phase 5) can be built in parallel once US1's T022 is done

---

## Parallel Example: Foundational Phase

```bash
Task: "Define shared TypeScript types in src/types.ts"
Task: "Implement chunkText() in src/lib/chunking.ts"
Task: "Implement embeddings wrapper in src/lib/embeddings.ts"
Task: "Implement vector store in src/lib/vectorStore.ts"
Task: "Scaffold src/main.tsx + index.html wired to tokens.css"
```

## Parallel Example: User Story 1

```bash
Task: "Implement components/Header.tsx"
Task: "Implement components/NotesInput.tsx"
Task: "Implement components/ModelLoader.tsx"
Task: "Implement components/QueryInput.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (blocks everything)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: run `quickstart.md` Scenario 1 independently
5. This alone is a working, deployable personal tool

### Incremental Delivery

1. Setup + Foundational → foundation ready
2. Add User Story 1 → validate → this is the MVP
3. Add User Story 2 → validate → answers are now verifiable
4. Add User Story 3 → validate → answers are now honest about their limits
5. Polish → deploy to GitHub Pages

## Notes

- 30 tasks total: 4 Setup, 8 Foundational, 10 for US1, 2 for US2, 2 for US3, 4 Polish
- Every implementation task lists an exact file path, per the checklist format
- Commit after each task or logical group
- Stop at any checkpoint to validate a story independently before continuing
