import { useEffect, useRef, useState } from 'react';
import Header from './components/Header';
import NotesInput from './components/NotesInput';
import ModelLoader from './components/ModelLoader';
import ChatPanel from './components/ChatPanel';
import QueryInput from './components/QueryInput';
import EmptyState from './components/EmptyState';
import { chunkText } from './lib/chunking';
import { embedChunks, embedText, loadEmbeddingModel } from './lib/embeddings';
import { generateAnswer, loadGenerationModel } from './lib/llm';
import { addChunks, clear, getChunks, search } from './lib/vectorStore';
import type { Answer, Chunk, DocumentSummary, Question } from './types';

/**
 * Represents a single Q&A turn in the conversation.
 * @property question - The user's question with embedding and metadata
 * @property answer - The generated answer and its status (streaming, answered, or no-match)
 * @property sourceChunks - Retrieved chunks that were used to generate the answer
 */
interface Turn {
  question: Question;
  answer: Answer;
  sourceChunks: Chunk[];
}

/**
 * Main application component managing RAG document indexing and Q&A conversation.
 * Orchestrates model loading, document ingestion, embedding, and answer generation.
 * Two-pane layout: document list (left), conversation (right).
 */
export default function App() {
  const [embeddingProgress, setEmbeddingProgress] = useState(0);
  const [embeddingDone, setEmbeddingDone] = useState(false);
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationDone, setGenerationDone] = useState(false);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const pasteCount = useRef(0);
  const loadStarted = useRef(false);

  // Load both embedding and generation models on mount, update progress callbacks.
  // useRef guard prevents double-loading in StrictMode (React 18 runs effects twice in dev).
  useEffect(() => {
    if (loadStarted.current) return;
    loadStarted.current = true;

    (async () => {
      try {
        await loadEmbeddingModel((pct) => setEmbeddingProgress(pct));
        setEmbeddingDone(true);
        await loadGenerationModel((pct) => setGenerationProgress(pct));
        setGenerationDone(true);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'failed to load models.');
      }
    })();
  }, []);

  const modelsReady = embeddingDone && generationDone;
  const queryDisabled = !modelsReady || documents.length === 0;
  const queryPlaceholder = !modelsReady
    ? 'model still loading...'
    : documents.length === 0
      ? 'paste or upload notes first...'
      : 'ask a question';

  /**
   * Ingests a document: chunks it, embeds all chunks, adds to vector store,
   * and updates the documents list in the sidebar.
   *
   * @param rawText - The document content to ingest
   * @param label - Display label for the document in the sidebar
   */
  const addDocument = async (rawText: string, label: string) => {
    const noteId = crypto.randomUUID();
    const chunks = chunkText(rawText, noteId, label);
    const embedded = await embedChunks(chunks);

    addChunks(embedded);
    setDocuments((prev) => [...prev, { id: noteId, label, chunkCount: embedded.length }]);
  };

  /**
   * Handles pasted note text. Assigns a label incrementing on repeat pastes
   * (e.g., "pasted note", "pasted note 2", ...). A failure (e.g. a transient
   * embedding error) is caught and surfaced via `ingestError` rather than left
   * as an unhandled rejection.
   *
   * @param rawText - Text from the paste textarea
   */
  const handleProcessPaste = async (rawText: string) => {
    pasteCount.current += 1;
    const label = pasteCount.current === 1 ? 'pasted note' : `pasted note ${pasteCount.current}`;
    setIngestError(null);
    try {
      await addDocument(rawText, label);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error';
      setIngestError(`failed to process "${label}": ${message}`);
    }
  };

  /**
   * Handles file uploads. Each file is ingested separately with its filename as label.
   * Each file is wrapped in its own try/catch so one failure doesn't abort the rest of
   * the batch; any failures are collected and reported together once the loop finishes.
   *
   * @param files - Array of files with name and text content
   */
  const handleUploadFiles = async (files: { name: string; text: string }[]) => {
    setIngestError(null);
    const failed: string[] = [];
    for (const file of files) {
      try {
        await addDocument(file.text, file.name);
      } catch {
        failed.push(file.name);
      }
    }
    if (failed.length > 0) {
      setIngestError(`failed to process: ${failed.join(', ')}`);
    }
  };

  /**
   * Resets the session: clears the vector store, ingested documents, and chat history,
   * so the user can start over without a full page reload (and without re-downloading
   * the already-cached models).
   */
  const handleStartOver = () => {
    clear();
    setDocuments([]);
    setTurns([]);
    setIngestError(null);
    pasteCount.current = 0;
  };

  /**
   * Handles user question: embeds it, searches for relevant chunks,
   * generates an answer, and appends the Q&A turn to the conversation.
   * Streams partial answer text as it arrives from the generation model.
   * A turn is added immediately so any failure in the pipeline (embedding, retrieval,
   * or generation) can be surfaced on that same turn as an 'error' status, rather than
   * an unhandled rejection that leaves the UI stuck mid-state.
   *
   * @param questionText - The user's question
   */
  const handleAskQuestion = async (questionText: string) => {
    const question: Question = {
      id: crypto.randomUUID(),
      text: questionText,
      // Question embedding is not stored in the turn (set to empty) since it's only needed for retrieval,
      // not for rendering or later replay. This saves memory in long conversations.
      embedding: new Float32Array(0),
      timestamp: Date.now(),
    };

    const streamingAnswer: Answer = {
      id: crypto.randomUUID(),
      questionId: question.id,
      status: 'streaming',
      text: '',
      sourceChunkIds: [],
    };
    setTurns((prev) => [...prev, { question, answer: streamingAnswer, sourceChunks: [] }]);

    try {
      const embedding = await embedText(questionText);
      const retrieved = search(embedding);
      const result = await generateAnswer(questionText, retrieved, (partial) => {
        // Update answer text as streaming tokens arrive
        setTurns((prev) =>
          prev.map((t) =>
            t.question.id === question.id ? { ...t, answer: { ...t.answer, text: partial } } : t,
          ),
        );
      });

      const sourceChunks = getChunks(result.sourceChunkIds);
      setTurns((prev) =>
        prev.map((t) =>
          t.question.id === question.id
            ? {
                ...t,
                answer: { ...t.answer, status: result.status, text: result.text, sourceChunkIds: result.sourceChunkIds },
                sourceChunks,
              }
            : t,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error';
      setTurns((prev) =>
        prev.map((t) =>
          t.question.id === question.id ? { ...t, answer: { ...t.answer, status: 'error', text: message } } : t,
        ),
      );
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Header canStartOver={documents.length > 0 || turns.length > 0} onStartOver={handleStartOver} />
      <ModelLoader
        embeddingProgress={embeddingProgress}
        embeddingDone={embeddingDone}
        generationProgress={generationProgress}
        generationDone={generationDone}
        loadError={loadError}
      />
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <aside
          style={{
            width: 380,
            flexShrink: 0,
            borderRight: '1px solid var(--border)',
            overflowY: 'auto',
          }}
        >
          <NotesInput
            disabled={!embeddingDone}
            documents={documents}
            ingestError={ingestError}
            onProcessPaste={handleProcessPaste}
            onUploadFiles={handleUploadFiles}
          />
        </aside>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {turns.length === 0 ? <EmptyState hasDocuments={documents.length > 0} /> : <ChatPanel turns={turns} />}
          <QueryInput disabled={queryDisabled} placeholder={queryPlaceholder} onSubmit={handleAskQuestion} />
        </div>
      </div>
    </div>
  );
}
