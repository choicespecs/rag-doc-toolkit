import type { Chunk, ScoredChunk } from '../types';

const DEFAULT_K = 4;

let store: Chunk[] = [];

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
 * Returns the top-k chunks by cosine similarity to the question embedding, descending.
 * Embeddings from embedText() are already normalized, so a dot product is equivalent
 * to cosine similarity here.
 */
export function search(questionEmbedding: Float32Array, k: number = DEFAULT_K): ScoredChunk[] {
  return store
    .map((chunk) => ({ chunk, score: dot(questionEmbedding, chunk.embedding!) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** Clears the store — called whenever notes are replaced for a new session/paste. */
export function clear(): void {
  store = [];
}

/** Resolves chunk ids (e.g. an Answer's sourceChunkIds) back to full chunks, preserving order. */
export function getChunks(ids: string[]): Chunk[] {
  return ids.map((id) => store.find((c) => c.id === id)).filter((c): c is Chunk => c !== undefined);
}
