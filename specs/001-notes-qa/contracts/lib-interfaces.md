# Contracts: Internal Module Interfaces

This project has no external API — it's a static, client-only app. The "contracts" here
are the internal TypeScript interfaces between `src/lib/*` modules and the UI layer,
which is what `tasks.md` implements against.

## `lib/chunking.ts`

```ts
function chunkText(rawText: string, noteId: string): Chunk[]
```
- Splits `rawText` into paragraph/sentence-aware chunks per the strategy in `research.md`.
- Returns `Chunk[]` with `embedding` left unset (embedding is a separate step).
- Merges any resulting chunk under ~5 words into its neighbor.

## `lib/embeddings.ts`

```ts
function loadEmbeddingModel(onProgress?: (pct: number) => void): Promise<void>
function embedText(text: string): Promise<Float32Array>
function embedChunks(chunks: Chunk[]): Promise<Chunk[]> // returns chunks with `embedding` populated
```
- `loadEmbeddingModel` downloads/initializes `Xenova/all-MiniLM-L6-v2` once; safe to call
  multiple times (no-ops if already loaded).
- `embedText` is used for both chunk embedding and question embedding — same model, same
  normalization, so results are directly comparable via cosine similarity.

## `lib/vectorStore.ts`

```ts
function addChunks(chunks: Chunk[]): void
function search(questionEmbedding: Float32Array, k?: number): { chunk: Chunk; score: number }[]
function clear(): void
```
- In-memory only; `clear()` is called whenever notes are replaced for a new session/paste.
- `search` returns results sorted by descending cosine similarity `score`, length ≤ `k`
  (default `k = 4`).

## `lib/llm.ts`

```ts
const RELEVANCE_THRESHOLD = 0.35 // see research.md — tunable

function loadGenerationModel(onProgress?: (pct: number) => void): Promise<void>
function generateAnswer(
  question: string,
  retrieved: { chunk: Chunk; score: number }[],
  onToken?: (partial: string) => void
): Promise<{ status: 'answered' | 'no-match'; text: string; sourceChunkIds: string[] }>
```
- `generateAnswer` MUST check `retrieved[0]?.score` against `RELEVANCE_THRESHOLD` before
  invoking the model at all. Below threshold (or `retrieved` empty): returns
  `{ status: 'no-match', text: '', sourceChunkIds: [] }` immediately — the model is never
  called, satisfying constitution Principle IV.
- Above threshold: streams tokens via `onToken`, resolves with the full answer and the
  `sourceChunkIds` of the chunks that were included in the prompt context.
