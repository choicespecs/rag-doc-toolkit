import { pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import type { Chunk } from '../types';

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';

/**
 * Pinned to a known-good commit rather than the mutable `main` branch, so the app
 * doesn't silently start fetching different weights if the upstream repo changes
 * (see docs/SECURITY.md §8, issue 5). Bump deliberately if the model needs updating:
 * https://huggingface.co/api/models/Xenova/all-MiniLM-L6-v2
 */
const MODEL_REVISION = '751bff37182d3f1213fa05d7196b954e230abad9';

let embedder: FeatureExtractionPipeline | null = null;
let loadPromise: Promise<void> | null = null;

/**
 * Downloads and initializes the embedding model. Produces L2-normalized embeddings.
 * Safe to call more than once — returns immediately if already loaded, or returns
 * the same promise if a load is already in progress.
 *
 * @param onProgress - Optional callback reporting progress as a fraction (0–1)
 * @returns Promise that resolves once the model is loaded and ready to embed
 */
export function loadEmbeddingModel(onProgress?: (pct: number) => void): Promise<void> {
  if (embedder) return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = pipeline('feature-extraction', MODEL_ID, {
    revision: MODEL_REVISION,
    progress_callback: (event: { status: string; progress?: number }) => {
      if (event.status === 'progress' && typeof event.progress === 'number') {
        onProgress?.(event.progress);
      }
    },
  }).then((pipe) => {
    embedder = pipe;
  });

  return loadPromise;
}

/**
 * Embeds a single piece of text (a chunk or a question) into a normalized semantic vector.
 * Produces L2-normalized embeddings suitable for cosine similarity retrieval.
 *
 * @param text - Text to embed (question, chunk content, etc.)
 * @returns L2-normalized embedding as a Float32Array
 * @throws {Error} If the embedding model has not been loaded yet
 */
export async function embedText(text: string): Promise<Float32Array> {
  if (!embedder) {
    throw new Error('Embedding model not loaded — call loadEmbeddingModel() first.');
  }
  const output = await embedder(text, { pooling: 'mean', normalize: true });
  return new Float32Array(output.data as Float32Array);
}

/**
 * Embeds all chunks in a batch, adding the embedding to each chunk object.
 * Calls embedText on each chunk serially; consider parallelizing if performance
 * becomes a bottleneck.
 *
 * @param chunks - Chunks to embed (without embeddings yet)
 * @returns New chunk objects with embeddings populated
 * @throws {Error} If the embedding model has not been loaded yet
 */
export async function embedChunks(chunks: Chunk[]): Promise<Chunk[]> {
  const embedded: Chunk[] = [];
  for (const chunk of chunks) {
    const embedding = await embedText(chunk.text);
    embedded.push({ ...chunk, embedding });
  }
  return embedded;
}
