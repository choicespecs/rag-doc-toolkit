import type { Answer, Chunk, Question } from '../types';
import ChatMessage from './ChatMessage';

interface ChatPanelProps {
  turns: { question: Question; answer: Answer; sourceChunks: Chunk[] }[];
}

export default function ChatPanel({ turns }: ChatPanelProps) {
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 'var(--space-6)' }}>
      {turns.map(({ question, answer, sourceChunks }) => (
        <ChatMessage key={question.id} questionText={question.text} answer={answer} sourceChunks={sourceChunks} />
      ))}
    </div>
  );
}
