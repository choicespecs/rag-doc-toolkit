# rag-doc-toolkit

A personal, fully client-side RAG tool: paste or upload notes, ask questions about
them, get answers grounded in your own text — with sources shown, and an honest
"no relevant notes found" when nothing matches. No backend, no API keys, no accounts.
Everything — embedding, retrieval, and generation — runs in your browser via
[Transformers.js](https://github.com/huggingface/transformers.js) and
[WebLLM](https://github.com/mlc-ai/web-llm). After the first visit (which downloads and
caches the models), it works fully offline.

Requires a WebGPU-capable browser (recent Chrome or Edge) for the generation step.

## Setup

```bash
npm install
npm run dev
```

Open the printed local URL. First load downloads ~1GB of model weights (embedding +
language model); subsequent visits load from browser cache in a few seconds.

## Scripts

- `npm run dev` — start the dev server
- `npm run build` — typecheck and build the static `dist/` bundle
- `npm run preview` — serve the built `dist/` bundle locally
- `npm run test` — run the unit test suite (chunking, vector search, relevance gate)

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, which builds the app and
publishes it to GitHub Pages. To enable: in the repo's Settings → Pages, set "Source" to
"GitHub Actions".

## How it works

1. **Chunk** — pasted/uploaded text is split into paragraph-aware passages (`src/lib/chunking.ts`)
2. **Embed** — each passage and each question is turned into a vector via
   `Xenova/all-MiniLM-L6-v2` (`src/lib/embeddings.ts`)
3. **Retrieve** — the question's vector is compared against all passage vectors via
   cosine similarity, in-memory (`src/lib/vectorStore.ts`)
4. **Answer** — if the best match is confident enough, the top passages are handed to a
   local WebLLM model (`Llama-3.2-1B-Instruct`) to generate a grounded answer; otherwise
   the app says so explicitly rather than guessing (`src/lib/llm.ts`)

Full design rationale, data model, and task breakdown live in `specs/001-notes-qa/`.

## Project docs

- [`specs/001-notes-qa/spec.md`](specs/001-notes-qa/spec.md) — feature spec
- [`specs/001-notes-qa/plan.md`](specs/001-notes-qa/plan.md) — technical plan
- [`specs/001-notes-qa/research.md`](specs/001-notes-qa/research.md) — key decisions and tuning notes
- [`specs/001-notes-qa/design.md`](specs/001-notes-qa/design.md) — UI design spec ("Terminal Focus")
- [`.specify/memory/constitution.md`](.specify/memory/constitution.md) — project principles

## Architecture & Documentation

The rag-doc-toolkit is a client-side React application with a two-pane layout (notes sidebar + chat main area) that implements a complete retrieval-augmented generation (RAG) pipeline entirely in the browser. The system is organized into four layers: a React UI component layer (`src/components`), a core RAG pipeline (`src/lib`) that handles text chunking, embedding, vector similarity search, and LLM-based answer generation, shared TypeScript types (`src/types.ts`), and styling (`src/styles`). All embedding and language models run locally via [Transformers.js](https://github.com/huggingface/transformers.js) and [WebLLM](https://github.com/mlc-ai/web-llm), with no backend API calls or external dependencies at runtime. Recent improvements include error handling (new AnswerStatus error state), multi-file upload with auto-processing, asymmetric paste/upload UX, and accessibility enhancements (aria-live, prefers-reduced-motion).

### Documentation

- **[docs/RAG_OVERVIEW.md](docs/RAG_OVERVIEW.md)** — What RAG is and how the chunking → embedding → vector store → retrieval → augmentation → generation pipeline works in general, mapped to this project's specific implementation of each stage.
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — System overview, 12-component breakdown, two-pane layout (notes sidebar + chat), tech stack, directory structure, configuration, and external integrations.
- **[docs/FLOW.md](docs/FLOW.md)** — Data flow, 5 request lifecycles (bootstrap, file upload, paste, ask-question, start-over), 6 data models, 4 async flows with streaming, AnswerStatus error state, and error propagation.
- **[docs/DESIGN.md](docs/DESIGN.md)** — 15 architectural decisions (including two-pane layout rationale, file/paste UX design, error handling, and CSP hardening), 9 recurring patterns, 9 technical debt items, and constraint-driven choices.
- **[docs/SECURITY.md](docs/SECURITY.md)** — Client-only app (0 auth mechanisms), 3 input entry points, 9 security issues (5 medium, 4 low), input validation audit, secrets management, and CSP configuration.

Source files use TypeScript with JSDoc/TSDoc comments on functions, components, and types. Inline comments are added selectively to non-obvious logic and algorithmic complexity.
