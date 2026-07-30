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
