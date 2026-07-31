# RAG Overview

A conceptual primer on Retrieval-Augmented Generation (RAG) — the pattern this whole
project is built around — followed by a map of how each stage is actually implemented in
`rag-doc-toolkit`. Where `docs/ARCHITECTURE.md`/`FLOW.md`/`DESIGN.md` describe *this
codebase* in detail, this document exists to explain *the general pattern* first, so the
code makes sense in context.

---

## 1. What problem RAG solves

A language model only "knows" what was baked into it during training — it has no
built-in awareness of your specific notes, a document you pasted five seconds ago, or
anything created after its training cutoff. RAG closes that gap without retraining the
model at all: at the moment a question is asked, the system **retrieves** the most
relevant passages from your own content and hands them to the model as extra context,
so it can **generate** an answer grounded in *that* text instead of guessing from
memory alone.

That's the whole idea in one sentence: **retrieve the relevant pieces, then generate an
answer using them.** Everything else is implementation detail around making retrieval
accurate and generation trustworthy.

---

## 2. The pipeline, end to end

```mermaid
flowchart LR
    A["Raw documents\n(notes, files, pasted text)"] --> B["Chunking\nsplit into passages"]
    B --> C["Embedding\ntext to vector"]
    C --> D["Vector store\nindexed by embedding"]

    Q["User question"] --> E["Embed the question\n(same model as C)"]
    E --> F["Retrieval\nfind most similar chunks in D"]
    D -.->|"similarity search"| F
    F --> G["Augmentation\nbuild a prompt from retrieved chunks + question"]
    G --> H["Generation\nLLM writes an answer"]
    H --> I["Answer, grounded in\nretrieved sources"]
```

### Stage by stage

**Chunking** — Long documents are too big to embed or search as a single unit (a 10-page
document isn't "about" one thing — it's about many things at different points), so text
is split into smaller passages first. Chunk size is a real design decision: too large and
a chunk mixes unrelated topics, diluting what its embedding represents; too small and a
chunk loses the surrounding context that gave it meaning. Most chunking strategies also
add a small **overlap** between adjacent chunks so a fact sitting right at a chunk
boundary doesn't get orphaned from the sentence that explained it.

**Embedding** — Each chunk (and later, each question) is run through an embedding model
that converts text into a fixed-length vector of numbers — a point in a high-dimensional
space where *semantically similar* text ends up positioned close together, even if it
doesn't share any of the same words. This is what makes "search by meaning" possible
instead of brittle keyword matching.

**Vector store** — Every chunk's embedding is kept somewhere searchable. At small scale
this can be as simple as an array you scan linearly; at large scale it's typically a
dedicated **vector database** (Pinecone, Weaviate, Qdrant, pgvector, Chroma, etc.) using
an approximate-nearest-neighbor (ANN) index so similarity search stays fast across
millions of vectors instead of degrading linearly with corpus size.

**Retrieval** — When a question comes in, it's embedded with the *same* embedding model
used for the chunks, so the two are directly comparable. The system then finds the
top-K chunks whose vectors are closest to the question's vector — usually measured by
**cosine similarity** (how similarly "angled" two vectors are, ignoring magnitude).

**Augmentation** — The retrieved chunks are inserted into a prompt template alongside the
original question — typically with framing like "using the following context, answer
this question" — before that combined prompt is sent to the language model. This step is
also where you decide how to handle untrusted content in the retrieved text (see
`docs/SECURITY.md` §2 for this project's approach to prompt-injection risk here).

**Generation** — The language model produces an answer using the augmented prompt as
input. Because the actual source passages are right there in the prompt, a capable model
can quote, summarize, or synthesize across them — and because those passages are visible
to the person asking, the answer can be checked against its stated sources rather than
trusted blindly.

**A responsible RAG system also needs a "no answer" path**: if nothing retrieved is
actually relevant to the question, the honest behavior is to say so, rather than letting
the model generate a fluent-sounding answer from thin air. This is easy to skip and
easy to regret — see the "Honest Retrieval" section below.

---

## 3. How `rag-doc-toolkit` implements each stage

| Stage | General approach | This project's implementation |
|---|---|---|
| Chunking | Fixed-size, semantic, or hybrid splitting, usually with overlap | Paragraph/sentence-aware splitting with a 20-word overlap — `src/lib/chunking.ts`, `chunkText()` |
| Embedding | A dedicated embedding model, often via an API or a local model | `Xenova/all-MiniLM-L6-v2` running fully in-browser via Transformers.js (WASM) — `src/lib/embeddings.ts` |
| Vector store | A dedicated vector database with ANN indexing, at scale | A plain in-memory array with a linear cosine-similarity scan — `src/lib/vectorStore.ts`. No real vector DB: there's no backend to host one against, and at "personal notes" scale (realistically hundreds to low-thousands of chunks) a linear scan is fast enough that ANN indexing would be unjustified complexity |
| Retrieval | Top-K similarity search, sometimes with re-ranking or hybrid (keyword + vector) search | Top-4 cosine similarity, no re-ranking, no keyword hybrid — `search()` in `vectorStore.ts` |
| Augmentation | Prompt template combining context + question, often with instructions to stay grounded | Numbered `[1]`, `[2]`... passages wrapped in explicit `<context>` tags with an untrusted-data framing instruction — `buildPrompt()` in `src/lib/llm.ts` |
| Generation | A hosted LLM API (GPT, Claude, etc.) in most production RAG systems | `Llama-3.2-1B-Instruct` (quantized) running fully in-browser via WebLLM over WebGPU — `src/lib/llm.ts` |
| "No answer" path | Often missing entirely, or handled by asking the model to self-assess confidence | A hard cosine-similarity threshold (`RELEVANCE_THRESHOLD`) gates generation *before* the model is ever called — see below |

The defining constraint that shapes every one of these choices here is **zero backend**
(`.specify/memory/constitution.md`, Principle I): every stage — including the parts that
are normally server-side, like embedding and generation — runs entirely in the visitor's
browser tab. That's why this project uses in-browser ML runtimes (Transformers.js,
WebLLM) instead of API calls to a hosted model, and a plain array instead of a hosted
vector database.

---

## 4. Honest Retrieval: the part most RAG tutorials skip

Small, local, quantized language models are especially easy to steer into a confident,
fluent, *wrong* answer when the retrieved context doesn't actually contain what was
asked. This project treats that failure mode as non-negotiable to prevent
(constitution Principle IV): before the model is ever invoked, the top retrieved chunk's
similarity score is checked against a fixed threshold. Below it, generation is skipped
entirely and the app says plainly that nothing relevant was found — a real "I don't
know," not a guess dressed up as one.

This threshold was **not** guessed once and left alone — an initial guess of 0.35 turned
out to reject genuinely answerable questions in practice. It was recalibrated to 0.15
using real measured similarity scores against actual test questions (documented in
`specs/001-notes-qa/research.md`), which surfaces a broader point worth remembering: with
this class of embedding model, "clearly related" text often scores much lower than
intuition suggests (roughly 0.24–0.30 in this project's own testing, not the 0.7+ people
often expect) — so any relevance threshold needs to be tuned against real data, not
picked from a gut feeling.

---

## 5. Where this project is a simplified RAG system, on purpose

If you go on to build or study other RAG systems, the pieces most likely to look
different from this one — usually because they're solving for scale, not because this
project got them "wrong" — are:

- **A real vector database** (Pinecone, Weaviate, Qdrant, pgvector, Chroma) with an ANN
  index, once linear scan stops being fast enough
- **Re-ranking**: a second, more expensive model re-scores the top-K results from a
  cheap initial retrieval pass, trading latency for precision
- **Hybrid search**: combining vector similarity with traditional keyword/BM25 search,
  since pure semantic search can sometimes miss an exact term match
- **Chunk metadata filtering**: narrowing retrieval by document, date, author, or tag
  before (or alongside) similarity search
- **Multi-turn retrieval**: re-retrieving based on the whole conversation so far, not
  just the latest question in isolation
- **A hosted, larger generation model**, once the "everything runs in one browser tab"
  constraint is lifted

None of these are missing by accident — see `docs/DESIGN.md` for the specific
constitution-driven trade-offs behind each simplification in this codebase.
