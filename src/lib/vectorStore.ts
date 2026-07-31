import type { Chunk, ScoredChunk } from '../types';

/**
 * Unvalidated default, not empirically tuned like RELEVANCE_THRESHOLD in llm.ts.
 * Bounds how many chunks get concatenated into the LLM prompt — kept small to keep
 * generation latency and context-window usage predictable for a 1B-parameter local
 * model, regardless of how many chunks are in the store. Revisit if the generation
 * model or typical prompt length changes materially.
 */
const DEFAULT_K = 4;

let store: Chunk[] = [];

/**
 * Computes the dot product of two vectors.
 * Since embeddings are L2-normalized, dot product equals cosine similarity.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Dot product (cosine similarity for normalized vectors)
 */
function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

/** Adds embedded chunks to the in-memory store. Chunks without an embedding are skipped. */
export function addChunks(chunks: Chunk[]): void {
  store.push(...chunks.filter((c) => c.embedding !== undefined));
}

/**
 * Performs a linear search over all indexed chunks, returning the top-k by similarity.
 * Returns chunks sorted by cosine similarity in descending order.
 * Embeddings from embedText() are pre-normalized, so dot product is equivalent to cosine similarity.
 *
 * @param questionEmbedding - L2-normalized question embedding
 * @param k - Number of top results to return. Defaults to DEFAULT_K (4)
 * @returns Array of ScoredChunk objects sorted by score descending
 */
export function search(questionEmbedding: Float32Array, k: number = DEFAULT_K): ScoredChunk[] {
  return store
    // All chunks in store have embeddings because addChunks() filters out chunks without embeddings.
    .map((chunk) => ({ chunk, score: dot(questionEmbedding, chunk.embedding!) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** Empties the store. */
export function clear(): void {
  store = [];
}

/**
 * Resolves chunk ids (e.g. an Answer's sourceChunkIds) back to full chunks, preserving order.
 * Silently skips any ids that don't match a stored chunk (stale references).
 */
export function getChunks(ids: string[]): Chunk[] {
  // Type guard filters undefined (not found) and narrows type from (Chunk | undefined)[] to Chunk[].
  return ids.map((id) => store.find((c) => c.id === id)).filter((c): c is Chunk => c !== undefined);
}
