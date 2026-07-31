import { beforeEach, describe, expect, it } from 'vitest';
import { addChunks, clear, search } from '../../src/lib/vectorStore';
import type { Chunk } from '../../src/types';

/**
 * Creates a test chunk with a given ID and embedding vector.
 *
 * @param id - Unique identifier for the chunk
 * @param embedding - Embedding values as a number array
 * @returns Chunk object suitable for testing
 */
function chunk(id: string, embedding: number[]): Chunk {
  return {
    id,
    noteId: 'note-1',
    sourceLabel: 'test',
    text: `chunk ${id}`,
    embedding: new Float32Array(embedding),
    startOffset: 0,
    endOffset: 0,
  };
}

describe('vectorStore', () => {
  beforeEach(() => {
    clear();
  });

  it('ranks results by descending cosine similarity to the query', () => {
    addChunks([
      chunk('far', [0, 1]), // orthogonal to [1, 0]
      chunk('close', [1, 0]), // identical to [1, 0]
      chunk('medium', [0.7, 0.7]),
    ]);

    const results = search(new Float32Array([1, 0]), 3);

    expect(results.map((r) => r.chunk.id)).toEqual(['close', 'medium', 'far']);
    expect(results[0].score).toBeGreaterThan(results[1].score);
    expect(results[1].score).toBeGreaterThan(results[2].score);
  });

  it('respects the k limit', () => {
    addChunks([chunk('a', [1, 0]), chunk('b', [1, 0]), chunk('c', [1, 0])]);
    expect(search(new Float32Array([1, 0]), 2)).toHaveLength(2);
  });

  it('skips chunks with no embedding', () => {
    addChunks([{ id: 'no-embed', noteId: 'note-1', sourceLabel: 'test', text: 'x', startOffset: 0, endOffset: 0 }]);
    expect(search(new Float32Array([1, 0]))).toHaveLength(0);
  });

  it('clear() empties the store', () => {
    addChunks([chunk('a', [1, 0])]);
    clear();
    expect(search(new Float32Array([1, 0]))).toHaveLength(0);
  });
});
