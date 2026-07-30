import type { Chunk } from '../types';

const MAX_CHUNK_WORDS = 220;
const OVERLAP_WORDS = 20;
const MIN_CHUNK_WORDS = 5;

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function lastWords(text: string, count: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.slice(-count).join(' ');
}

function splitIntoParagraphs(rawText: string): string[] {
  return rawText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

function splitIntoSentences(paragraph: string): string[] {
  return paragraph
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

interface Unit {
  text: string;
  startOffset: number;
  endOffset: number;
}

/** Packs sentences into pieces no larger than MAX_CHUNK_WORDS, used only as a fallback for paragraphs that exceed it on their own. */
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
 */
export function chunkText(rawText: string, noteId: string): Chunk[] {
  const units = buildUnits(rawText);
  if (units.length === 0) return [];

  const chunks: Chunk[] = [];
  let currentUnits: Unit[] = [];
  let currentWords = 0;
  let overlapPrefix = '';

  const flush = () => {
    if (currentUnits.length === 0) return;
    const text = (overlapPrefix ? overlapPrefix + ' ' : '') + currentUnits.map((u) => u.text).join(' ');
    chunks.push({
      id: crypto.randomUUID(),
      noteId,
      text,
      startOffset: currentUnits[0].startOffset,
      endOffset: currentUnits[currentUnits.length - 1].endOffset,
    });
  };

  for (const unit of units) {
    const unitWords = wordCount(unit.text);
    if (currentWords > 0 && currentWords + unitWords > MAX_CHUNK_WORDS) {
      flush();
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
