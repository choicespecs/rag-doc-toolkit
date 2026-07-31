import { describe, expect, it } from 'vitest';
import { chunkText } from '../../src/lib/chunking';

/**
 * Generates n space-separated dummy words for testing.
 * Each word is labeled (e.g., "word0", "word1", or "a0", "a1" if label='a').
 *
 * @param n - Number of words to generate
 * @param label - Prefix for each word (default "word")
 * @returns String of n space-separated dummy words
 */
function words(n: number, label = 'word'): string {
  return Array.from({ length: n }, (_, i) => `${label}${i}`).join(' ');
}

describe('chunkText', () => {
  it('returns no chunks for empty input', () => {
    expect(chunkText('', 'note-1')).toEqual([]);
  });

  it('keeps a single short paragraph as one chunk', () => {
    const text = words(50);
    const chunks = chunkText(text, 'note-1');
    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toBe(text);
    expect(chunks[0].noteId).toBe('note-1');
  });

  it('packs multiple short paragraphs into a single chunk when they fit', () => {
    const paragraphs = [words(40, 'a'), words(40, 'b'), words(40, 'c')];
    const text = paragraphs.join('\n\n');
    const chunks = chunkText(text, 'note-1');
    expect(chunks).toHaveLength(1);
    for (const p of paragraphs) {
      expect(chunks[0].text).toContain(p);
    }
  });

  it('splits into multiple chunks once the word budget is exceeded, in paragraph order', () => {
    const first = words(200, 'a');
    const second = words(200, 'b');
    const text = [first, second].join('\n\n');
    const chunks = chunkText(text, 'note-1');
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].text).toContain('a0');
    expect(chunks[chunks.length - 1].text).toContain(`b199`);
  });

  it('merges a tiny trailing paragraph into the previous chunk instead of leaving it standalone', () => {
    const first = words(200, 'a');
    const tiny = 'ok fine done';
    const text = [first, tiny].join('\n\n');
    const chunks = chunkText(text, 'note-1');
    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toContain('ok fine done');
  });
});
