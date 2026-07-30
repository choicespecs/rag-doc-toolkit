# Implementation Plan: Ask Questions Over Your Own Notes

**Branch**: `001-notes-qa` | **Date**: 2026-07-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-notes-qa/spec.md`

## Summary

A single-page web app where the user pastes/uploads notes, and asks natural-language
questions about them. All processing — chunking, embedding, similarity search, and
answer generation — runs entirely client-side in the browser (Transformers.js for
embeddings, WebLLM for generation via WebGPU). The build output is static files only,
deployable to GitHub Pages with no backend of any kind.

## Technical Context

**Language/Version**: TypeScript 5.x, targeting modern evergreen browsers (ES2020+)

**Primary Dependencies**: React 18, Vite 5, `@huggingface/transformers` (Transformers.js)
for embeddings, `@mlc-ai/web-llm` for generation

**Storage**: N/A — no application database. Browser Cache API / IndexedDB is used only
by Transformers.js and WebLLM to cache downloaded model weight files between visits.

**Testing**: Vitest for unit tests of pure logic (chunking, cosine similarity, prompt
construction, low-relevance detection). ML pipeline behavior (actual embedding/generation
quality) is verified manually in-browser per `quickstart.md`, not via automated model tests.

**Target Platform**: Static web app served via GitHub Pages; requires a WebGPU-capable
browser (recent desktop Chrome/Edge) for the generation step.

**Project Type**: Single-page web application, frontend-only (no backend)

**Performance Goals**: First answer within 2 minutes on a first-time visit including
model download (SC-001); under 15 seconds on repeat visits with cached models (SC-002);
embedding + retrieval feels near-instant (<1s) for typical personal note volumes.

**Constraints**: Zero backend; must build to static files deployable on GitHub Pages;
fully offline-capable after first load; no network calls except the initial one-time
model weight download; no note content or questions ever transmitted anywhere.

**Scale/Scope**: Single user, single session at a time. Designed for "your own notes"
volumes — realistically up to a few hundred chunks per session, not a large document
corpus or multi-user index.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Notes |
|---|---|---|
| I. Zero-Backend, Static-Only | PASS | Vite build output is static HTML/CSS/JS only; deploys to GitHub Pages via Actions; no server code anywhere. |
| II. Client-Side ML Only | PASS | Transformers.js (embeddings) and WebLLM (generation) both execute entirely in the browser on the user's own hardware. |
| III. Session-Ephemeral Notes, Cached Models | PASS | Notes live in React state only (cleared on reload); model weights use Transformers.js/WebLLM's built-in Cache API caching. |
| IV. Honest Retrieval (NON-NEGOTIABLE) | PASS | A similarity-threshold check gates generation (see `research.md`); below-threshold questions short-circuit to an explicit "no relevant notes found" response, never a generated guess. |
| V. Simplicity & Learning Over Robustness | PASS | No auth/backend/database; React local state (no external state library); minimal test surface scoped to pure logic. |
| Design constraint (Terminal Focus) | PASS | UI implementation will consume the CSS tokens defined in `design.md` (dark, JetBrains Mono, zero-radius, single green accent). |

No violations — Complexity Tracking table is not applicable.

## Project Structure

### Documentation (this feature)

```text
specs/001-notes-qa/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md         # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output (internal module contracts)
├── design.md            # UI design spec (from brainstorming Step 4c)
└── tasks.md             # Phase 2 output (/speckit-tasks — not created by this command)
```

### Source Code (repository root)

```text
src/
├── main.tsx                  # App entry point
├── App.tsx                   # Root component, top-level state
├── types.ts                  # Shared TS types (Chunk, Question, Answer, etc.)
├── components/
│   ├── Header.tsx
│   ├── NotesInput.tsx        # Paste/upload UI + chunk count
│   ├── ModelLoader.tsx       # Terminal-log style model load progress
│   ├── ChatPanel.tsx         # Scrollable Q&A history
│   ├── ChatMessage.tsx       # One turn (question or streamed answer)
│   ├── SourceList.tsx        # Numbered source snippets under an answer
│   ├── QueryInput.tsx        # Bottom-fixed terminal-prompt input
│   └── EmptyState.tsx        # Pre-notes placeholder
├── lib/
│   ├── chunking.ts           # Paragraph/sentence-aware text splitter
│   ├── embeddings.ts         # Transformers.js load/embed wrapper
│   ├── vectorStore.ts        # In-memory store + cosine similarity search
│   └── llm.ts                # WebLLM load + streamed generation wrapper
└── styles/
    └── tokens.css            # Design tokens from design.md

tests/
└── unit/
    ├── chunking.test.ts
    ├── vectorStore.test.ts
    └── llm.test.ts           # prompt construction + threshold logic only

public/                       # Static assets (favicon, etc.)
index.html
vite.config.ts
```

**Structure Decision**: Single Vite/React frontend project at the repository root — no
backend/frontend split, since there is no backend. This is the "single project" layout
adapted for a static SPA, per the Zero-Backend constitution principle.

## Complexity Tracking

*No constitution violations — this section is not applicable.*
