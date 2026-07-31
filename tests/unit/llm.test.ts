import { describe, expect, it } from 'vitest';
import { generateAnswer, RELEVANCE_THRESHOLD } from '../../src/lib/llm';
import type { Chunk, ScoredChunk } from '../../src/types';

/**
 * Creates a ScoredChunk with a given similarity score for testing.
 * Uses a stub chunk for simplicity.
 *
 * @param score - Cosine similarity score to assign
 * @returns ScoredChunk with the given score
 */
function scored(score: number): ScoredChunk {
  const chunk: Chunk = {
    id: 'c1',
    noteId: 'n1',
    sourceLabel: 'test',
    text: 'some note text',
    embedding: new Float32Array([1]),
    startOffset: 0,
    endOffset: 0,
  };
  return { chunk, score };
}

describe('generateAnswer relevance gate', () => {
  it('returns no-match without calling the model when there are no retrieved chunks', async () => {
    const result = await generateAnswer('what is X?', []);
    expect(result).toEqual({ status: 'no-match', text: '', sourceChunkIds: [] });
  });

  it('returns no-match without calling the model when the top score is below the threshold', async () => {
    const result = await generateAnswer('what is X?', [scored(RELEVANCE_THRESHOLD - 0.01)]);
    expect(result).toEqual({ status: 'no-match', text: '', sourceChunkIds: [] });
  });

  it('attempts generation (and fails fast on an unloaded model) when the top score meets the threshold', async () => {
    // No model has been loaded in this test environment, so crossing the gate
    // should reach the "model not loaded" guard rather than silently no-matching.
    await expect(generateAnswer('what is X?', [scored(RELEVANCE_THRESHOLD)])).rejects.toThrow(
      /not loaded/,
    );
  });
});
