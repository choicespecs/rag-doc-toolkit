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
import type { Answer, Chunk, Question } from './types';

interface Turn {
  question: Question;
  answer: Answer;
  sourceChunks: Chunk[];
}

export default function App() {
  const [embeddingProgress, setEmbeddingProgress] = useState(0);
  const [embeddingDone, setEmbeddingDone] = useState(false);
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationDone, setGenerationDone] = useState(false);

  const [chunkCount, setChunkCount] = useState(0);
  const [turns, setTurns] = useState<Turn[]>([]);
  const loadStarted = useRef(false);

  useEffect(() => {
    if (loadStarted.current) return;
    loadStarted.current = true;

    (async () => {
      await loadEmbeddingModel((pct) => setEmbeddingProgress(pct));
      setEmbeddingDone(true);
      await loadGenerationModel((pct) => setGenerationProgress(pct));
      setGenerationDone(true);
    })();
  }, []);

  const modelsReady = embeddingDone && generationDone;
  const queryDisabled = !modelsReady || chunkCount === 0;
  const queryPlaceholder = !modelsReady
    ? 'model still loading...'
    : chunkCount === 0
      ? 'paste notes first...'
      : 'ask a question';

  const handleEmbed = async (rawText: string) => {
    const noteId = crypto.randomUUID();
    const chunks = chunkText(rawText, noteId);
    const embedded = await embedChunks(chunks);

    clear();
    addChunks(embedded);
    setChunkCount(embedded.length);
  };

  const handleAskQuestion = async (questionText: string) => {
    const embedding = await embedText(questionText);
    const question: Question = {
      id: crypto.randomUUID(),
      text: questionText,
      embedding,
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

    const retrieved = search(embedding);
    const result = await generateAnswer(questionText, retrieved, (partial) => {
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
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Header />
      <ModelLoader
        embeddingProgress={embeddingProgress}
        embeddingDone={embeddingDone}
        generationProgress={generationProgress}
        generationDone={generationDone}
      />
      <NotesInput disabled={!embeddingDone} chunkCount={chunkCount} onEmbed={handleEmbed} />
      {turns.length === 0 ? <EmptyState /> : <ChatPanel turns={turns} />}
      <QueryInput disabled={queryDisabled} placeholder={queryPlaceholder} onSubmit={handleAskQuestion} />
    </div>
  );
}
