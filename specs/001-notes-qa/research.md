# Phase 0 Research: Ask Questions Over Your Own Notes

All technical unknowns from the brainstorming discussion are resolved below — there are
no remaining `NEEDS CLARIFICATION` markers.

## Generation model & runtime

**Decision**: WebLLM (`@mlc-ai/web-llm`) running `Llama-3.2-1B-Instruct-q4f16_1-MLC` as
the default model, via WebGPU.

**Rationale**: WebLLM's prebuilt, quantized chat models give materially better answer
quality than WASM-only alternatives, at an acceptable ~900MB download for a one-time
setup on the user's own recent-Chrome/modern-laptop setup (confirmed during
brainstorming). The 1B variant balances answer quality against download size and
in-browser memory pressure; `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` is a documented fallback
if 1B quality proves too weak in practice.

**Alternatives considered**: Transformers.js-only generation (WASM) — rejected, quality
too low per the framework comparison. A larger WebLLM model (3B+) — rejected as default
to keep first-load time reasonable; can be offered later as a user-selectable option.

## Embedding model & runtime

**Decision**: Transformers.js (`@huggingface/transformers`) running
`Xenova/all-MiniLM-L6-v2` (quantized ONNX, ~23MB) via WASM.

**Rationale**: Small, fast, well-established default for in-browser semantic search;
WASM is sufficient for embeddings (unlike generation, this doesn't need WebGPU), keeping
the embedding step usable even in edge cases where WebGPU init is slow.

**Alternatives considered**: Using WebLLM for embeddings too — rejected, WebLLM doesn't
specialize in embedding models the way Transformers.js does; splitting the two libraries
by their respective strength is simpler than forcing one library to do both.

## Chunking strategy

**Decision**: Paragraph-aware splitting with a target chunk size of ~150–250 words and
~20-word overlap between adjacent chunks.

**Rationale**: Splitting on paragraph boundaries (falling back to sentence boundaries for
long paragraphs) avoids severing ideas mid-thought, addressing the "bad chunk boundaries"
risk flagged during architecture design. Overlap reduces the chance a fact is stranded at
a chunk boundary and missed by retrieval.

**Alternatives considered**: Fixed-character-count chunking — rejected as the simplest
option but the one most likely to break sentences awkwardly, per the architecture
discussion's stated risk.

## Retrieval & the "honest no-answer" gate

**Decision**: Compute cosine similarity between the question embedding and all chunk
embeddings; take the top-K (K=4) matches. If the top match's similarity is below a fixed
threshold, skip generation entirely and return the fixed "no relevant notes found for
that question" response defined in `design.md`'s empty-state spec.

**Rationale**: Directly implements constitution Principle IV (Honest Retrieval,
non-negotiable) and spec requirement FR-006. A hard similarity gate is simpler and more
predictable than asking the LLM to self-assess confidence, which small models do
unreliably.

**Alternatives considered**: Asking the LLM itself to judge relevance — rejected, adds
latency and is exactly the kind of self-assessment small local models are unreliable at.

**Threshold calibration (T026)**: The originally planned starting value of 0.35 was
tested manually against `quickstart.md` and found far too strict — it rejected genuinely
answerable questions. Real measurements against `Xenova/all-MiniLM-L6-v2` embeddings,
single-paragraph notes chunks, and short natural-language questions:

| Question | Relevant to notes? | Top cosine similarity |
|---|---|---|
| "What TTL did we choose and why?" | Yes | 0.244 |
| "How does deployment work?" | Yes | 0.298 |
| "What testing framework do we use?" | No (adjacent topic, not covered) | 0.097 |
| "What is my favorite pizza topping?" | No (unrelated) | -0.022 |

Relevant questions clustered at 0.24–0.30; unrelated/uncovered questions stayed at or
below ~0.10. **`RELEVANCE_THRESHOLD` is set to 0.15** — it sits with margin below the
observed relevant cluster and with margin above the observed irrelevant cluster. This is
a general characteristic of MiniLM-style sentence embeddings on short question vs.
paragraph-length passage pairs: genuinely related text commonly scores well below the
~0.7+ similarity people intuitively expect, so a much lower threshold than the initial
guess was necessary. If false "no relevant notes found" responses are observed in
practice, lower this constant further; if answers start appearing for clearly unrelated
questions, raise it.

## Vector store

**Decision**: A plain in-memory array of `{ id, text, embedding }` objects; similarity
search is a linear scan computing cosine similarity (via normalized dot product) against
every chunk.

**Rationale**: At personal-notes scale (realistically well under a few thousand chunks
per session), a linear scan is fast enough that an approximate-nearest-neighbor index
would be unjustified complexity — directly per constitution Principle V (Simplicity &
Learning Over Robustness).

**Alternatives considered**: A JS ANN library (e.g., hnswlib-wasm) — rejected as
premature optimization for this scale.

## Model weight caching

**Decision**: Rely on Transformers.js's and WebLLM's built-in Cache API-based caching
(both libraries cache downloaded model shards automatically); no custom caching code.

**Rationale**: Both libraries already solve this correctly out of the box — writing
custom caching would violate the Simplicity principle for no benefit.

**Alternatives considered**: Manual IndexedDB caching layer — rejected, redundant with
library defaults.

## State management

**Decision**: React's built-in `useState`/`useReducer`, no external state library.

**Rationale**: App state (notes, chunks, chat history, model-load status) is small and
local to a single page; per Principle V, an external state library would be unjustified
weight.

**Alternatives considered**: Redux, Zustand — rejected as unnecessary for this scope.

## Deployment

**Decision**: GitHub Actions workflow that runs `vite build` and publishes `dist/` to
GitHub Pages (via `actions/deploy-pages`).

**Rationale**: Standard, low-maintenance static deployment path that matches the
Zero-Backend, Static-Only constitution principle exactly.

**Alternatives considered**: Manual `gh-pages` branch pushes — rejected in favor of an
automated, repeatable Action.
