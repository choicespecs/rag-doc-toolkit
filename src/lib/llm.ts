import { CreateMLCEngine, type MLCEngine } from '@mlc-ai/web-llm';
import type { ScoredChunk } from '../types';

const MODEL_ID = 'Llama-3.2-1B-Instruct-q4f16_1-MLC';

/**
 * Below this cosine similarity, the top retrieved chunk is considered
 * unrelated to the question — see research.md for rationale and tuning notes.
 */
export const RELEVANCE_THRESHOLD = 0.15;

let engine: MLCEngine | null = null;
let loadPromise: Promise<void> | null = null;

/** Downloads and initializes the generation model. Safe to call more than once. */
export function loadGenerationModel(onProgress?: (pct: number) => void): Promise<void> {
  if (engine) return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = CreateMLCEngine(MODEL_ID, {
    initProgressCallback: (report) => onProgress?.(report.progress),
  }).then((created) => {
    engine = created;
  });

  return loadPromise;
}

function buildPrompt(question: string, retrieved: ScoredChunk[]): string {
  const context = retrieved.map((r, i) => `[${i + 1}] ${r.chunk.text}`).join('\n\n');
  return [
    'Answer the question using only the numbered context passages below.',
    "If the passages don't fully answer it, say what they do cover rather than guessing.",
    '',
    context,
    '',
    `Question: ${question}`,
  ].join('\n');
}

export interface GeneratedAnswer {
  status: 'answered' | 'no-match';
  text: string;
  sourceChunkIds: string[];
}

/**
 * Generates an answer grounded in the retrieved chunks. If the top match's
 * similarity is below RELEVANCE_THRESHOLD, the model is never called and a
 * 'no-match' result is returned immediately — per constitution Principle IV.
 */
export async function generateAnswer(
  question: string,
  retrieved: ScoredChunk[],
  onToken?: (partial: string) => void,
): Promise<GeneratedAnswer> {
  if (!retrieved[0] || retrieved[0].score < RELEVANCE_THRESHOLD) {
    return { status: 'no-match', text: '', sourceChunkIds: [] };
  }

  if (!engine) {
    throw new Error('Generation model not loaded — call loadGenerationModel() first.');
  }

  const stream = await engine.chat.completions.create({
    messages: [{ role: 'user', content: buildPrompt(question, retrieved) }],
    stream: true,
  });

  let text = '';
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content ?? '';
    if (delta) {
      text += delta;
      onToken?.(text);
    }
  }

  return {
    status: 'answered',
    text,
    sourceChunkIds: retrieved.map((r) => r.chunk.id),
  };
}
