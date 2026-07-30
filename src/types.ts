export interface Note {
  id: string;
  rawText: string;
  sourceType: 'paste' | 'upload';
  fileName?: string;
  createdAt: number;
}

export interface Chunk {
  id: string;
  noteId: string;
  text: string;
  embedding?: Float32Array;
  startOffset: number;
  endOffset: number;
}

export interface Question {
  id: string;
  text: string;
  embedding: Float32Array;
  timestamp: number;
}

export type AnswerStatus = 'streaming' | 'answered' | 'no-match';

export interface Answer {
  id: string;
  questionId: string;
  status: AnswerStatus;
  text: string;
  sourceChunkIds: string[];
}

export interface ScoredChunk {
  chunk: Chunk;
  score: number;
}
