import type { Chunk } from '../types';

const MAX_CHUNK_WORDS = 220;
const OVERLAP_WORDS = 20;
const MIN_CHUNK_WORDS = 5;

/**
 * Counts space-separated words in text.
 *
 * @param text - Text to count words in
 * @returns Number of whitespace-separated tokens
 */
function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Extracts the last N words from text.
 *
 * @param text - Text to extract from
 * @param count - Number of words to extract
 * @returns The last N words joined by spaces
 */
function lastWords(text: string, count: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.slice(-count).join(' ');
}

/**
 * Splits text into paragraphs on double newlines.
 *
 * @param rawText - Raw text with paragraph breaks
 * @returns Array of trimmed, non-empty paragraphs
 */
function splitIntoParagraphs(rawText: string): string[] {
  return rawText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/**
 * Splits a paragraph into sentences using a regex lookahead/lookbehind.
 * Matches sentence boundaries: period/exclamation/question mark followed by space
 * and an uppercase letter or digit or quotation mark.
 *
 * @param paragraph - Paragraph text to split
 * @returns Array of trimmed, non-empty sentences
 */
function splitIntoSentences(paragraph: string): string[] {
  return paragraph
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Represents a logical text unit (sentence or paragraph part) with byte offsets in the original text.
 * Used internally during chunking to preserve position information.
 *
 * @property text - The unit's text content
 * @property startOffset - Byte position in rawText where this unit starts
 * @property endOffset - Byte position in rawText where this unit ends
 */
interface Unit {
  text: string;
  startOffset: number;
  endOffset: number;
}

/**
 * Packs sentences into pieces no larger than MAX_CHUNK_WORDS.
 * Fallback for paragraphs that exceed MAX_CHUNK_WORDS on their own;
 * returns multiple pieces by greedily combining sentences.
 *
 * @param sentences - Array of sentences to pack
 * @returns Array of packed sentence groups, each under MAX_CHUNK_WORDS
 */
function packSentences(sentences: string[]): string[] {
  const pieces: string[] = [];
  let current: string[] = [];
  let currentWords = 0;

  for (const sentence of sentences) {
    const sentenceWords = wordCount(sentence);
    if (currentWords > 0 && currentWords + sentenceWords > MAX_CHUNK_WORDS) {
      pieces.push(current.join(' '));
      current = [];
      currentWords = 0;
    }
    current.push(sentence);
    currentWords += sentenceWords;
  }
  if (current.length > 0) pieces.push(current.join(' '));

  return pieces;
}

/**
 * Converts raw text to logical units (sentences/paragraphs) while tracking their offsets in the original text.
 * Paragraphs under MAX_CHUNK_WORDS are kept whole; longer ones are split into sentences then packed.
 *
 * @param rawText - The source text to break into units
 * @returns Array of Unit objects with text and byte offset information
 */
function buildUnits(rawText: string): Unit[] {
  const paragraphs = splitIntoParagraphs(rawText);
  const units: Unit[] = [];
  let cursor = 0;

  for (const paragraph of paragraphs) {
    const pieces =
      wordCount(paragraph) <= MAX_CHUNK_WORDS ? [paragraph] : packSentences(splitIntoSentences(paragraph));

    for (const piece of pieces) {
      const start = rawText.indexOf(piece, cursor);
      if (start === -1) continue;
      const end = start + piece.length;
      units.push({ text: piece, startOffset: start, endOffset: end });
      cursor = end;
    }
  }

  return units;
}

/**
 * Post-processes chunks to avoid tiny trailing pieces.
 * If the last chunk has fewer than MIN_CHUNK_WORDS, merges it into the previous chunk
 * and adjusts the previous chunk's end offset.
 *
 * @param chunks - Array of chunks to process
 * @returns Modified chunks array with tiny trailing chunk merged if applicable
 */
function mergeTinyTrailingChunk(chunks: Chunk[]): Chunk[] {
  if (chunks.length < 2) return chunks;
  const last = chunks[chunks.length - 1];
  if (wordCount(last.text) < MIN_CHUNK_WORDS) {
    const prev = chunks[chunks.length - 2];
    prev.text = `${prev.text} ${last.text}`.trim();
    prev.endOffset = last.endOffset;
    return chunks.slice(0, -1);
  }
  return chunks;
}

/**
 * Splits raw note text into paragraph/sentence-aware chunks with a small
 * word overlap between adjacent chunks, per research.md's chunking strategy.
 * Returned chunks have no `embedding` yet — that's a separate step.
 *
 * @param rawText - The note text to chunk
 * @param noteId - UUID of the document this text belongs to
 * @param sourceLabel - Display label for the source (e.g., filename or "pasted note")
 * @returns Array of Chunk objects without embeddings; caller must embed separately
 */
export function chunkText(rawText: string, noteId: string, sourceLabel = ''): Chunk[] {
  const units = buildUnits(rawText);
  if (units.length === 0) return [];

  const chunks: Chunk[] = [];
  let currentUnits: Unit[] = [];
  let currentWords = 0;
  let overlapPrefix = '';

  const flush = () => {
    if (currentUnits.length === 0) return;
    // Prepend overlap from the previous chunk to provide semantic context without data duplication
    const text = (overlapPrefix ? overlapPrefix + ' ' : '') + currentUnits.map((u) => u.text).join(' ');
    chunks.push({
      id: crypto.randomUUID(),
      noteId,
      sourceLabel,
      text,
      startOffset: currentUnits[0].startOffset,
      endOffset: currentUnits[currentUnits.length - 1].endOffset,
    });
  };

  for (const unit of units) {
    const unitWords = wordCount(unit.text);
    if (currentWords > 0 && currentWords + unitWords > MAX_CHUNK_WORDS) {
      flush();
      // Extract last N words from the chunk we just flushed to use as overlap context for the next chunk
      overlapPrefix = lastWords(currentUnits.map((u) => u.text).join(' '), OVERLAP_WORDS);
      currentUnits = [];
      currentWords = 0;
    }
    currentUnits.push(unit);
    currentWords += unitWords;
  }
  flush();

  return mergeTinyTrailingChunk(chunks);
}
