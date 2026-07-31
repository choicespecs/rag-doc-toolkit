/**
 * Metadata summary for a document (note or uploaded file) in the sidebar.
 *
 * @property id - Unique identifier (UUID)
 * @property label - Display name (filename or "pasted note #")
 * @property chunkCount - Number of chunks this document was split into
 */
export interface DocumentSummary {
  id: string;
  label: string;
  chunkCount: number;
}

/**
 * A text chunk extracted from a document, with optional embedding for retrieval.
 *
 * @property id - Unique identifier (UUID)
 * @property noteId - Parent document UUID this chunk belongs to
 * @property sourceLabel - Display label from the parent document (filename, etc.)
 * @property text - Chunk text content, possibly with overlap prefix from adjacent chunks
 * @property embedding - L2-normalized feature vector for semantic search (optional until embedded)
 * @property startOffset - Byte offset in original document where this chunk's own (non-overlap)
 *   content starts. NOT adjusted for the overlap prefix that may be prepended to `text` — so
 *   `text.length` can exceed `endOffset - startOffset`. Only used for chunk identity/ordering
 *   today, not for slicing back into the original text.
 * @property endOffset - Byte offset in original document where this chunk's own content ends
 */
export interface Chunk {
  id: string;
  noteId: string;
  sourceLabel: string;
  text: string;
  embedding?: Float32Array;
  startOffset: number;
  endOffset: number;
}

/**
 * A user question with its embedded representation.
 *
 * @property id - Unique identifier (UUID)
 * @property text - The question text as typed by the user
 * @property embedding - L2-normalized feature vector for semantic search
 * @property timestamp - Unix milliseconds when the question was asked
 */
export interface Question {
  id: string;
  text: string;
  embedding: Float32Array;
  timestamp: number;
}

/**
 * Answer generation status.
 * - 'streaming': answer is being generated, tokens arriving
 * - 'answered': generation complete, answer grounded in sources
 * - 'no-match': retrieval confidence too low, honest refusal
 * - 'error': the pipeline (embedding/retrieval/generation) threw; `text` holds the message
 */
export type AnswerStatus = 'streaming' | 'answered' | 'no-match' | 'error';

/**
 * An AI-generated answer to a user question.
 *
 * @property id - Unique identifier (UUID)
 * @property questionId - ID of the question this answers
 * @property status - Answer status (streaming, answered, no-match, or error)
 * @property text - Answer text content (empty if no-match; error message if error)
 * @property sourceChunkIds - IDs of chunks that supported the answer (empty if no-match/error)
 */
export interface Answer {
  id: string;
  questionId: string;
  status: AnswerStatus;
  text: string;
  sourceChunkIds: string[];
}

/**
 * A chunk paired with its similarity score to a query embedding.
 *
 * @property chunk - The chunk object
 * @property score - Cosine similarity score (0–1 for normalized embeddings, higher is better)
 */
export interface ScoredChunk {
  chunk: Chunk;
  score: number;
}
