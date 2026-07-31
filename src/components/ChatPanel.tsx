import type { Answer, Chunk, Question } from '../types';
import ChatMessage from './ChatMessage';

/**
 * Props for ChatPanel component.
 * @property turns - Array of conversation turns, each containing a question, answer, and source chunks
 */
interface ChatPanelProps {
  turns: { question: Question; answer: Answer; sourceChunks: Chunk[] }[];
}

/**
 * Renders the scrollable conversation history.
 * Maps over turns and renders each as a ChatMessage component.
 */
export default function ChatPanel({ turns }: ChatPanelProps) {
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 'var(--space-6)' }}>
      {turns.map(({ question, answer, sourceChunks }) => (
        <ChatMessage key={question.id} questionText={question.text} answer={answer} sourceChunks={sourceChunks} />
      ))}
    </div>
  );
}
