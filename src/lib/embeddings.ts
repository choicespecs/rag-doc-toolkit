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

/** Downloads and initializes the embedding model. Safe to call more than once. */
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

/** Embeds a single piece of text (a chunk or a question) into a normalized vector. */
export async function embedText(text: string): Promise<Float32Array> {
  if (!embedder) {
    throw new Error('Embedding model not loaded — call loadEmbeddingModel() first.');
  }
  const output = await embedder(text, { pooling: 'mean', normalize: true });
  return new Float32Array(output.data as Float32Array);
}

/** Embeds every chunk's text, returning new chunk objects with `embedding` populated. */
export async function embedChunks(chunks: Chunk[]): Promise<Chunk[]> {
  const embedded: Chunk[] = [];
  for (const chunk of chunks) {
    const embedding = await embedText(chunk.text);
    embedded.push({ ...chunk, embedding });
  }
  return embedded;
}
