import type { Answer, Chunk } from '../types';
import SourceList from './SourceList';

interface ChatMessageProps {
  questionText: string;
  answer: Answer;
  sourceChunks: Chunk[];
}

export default function ChatMessage({ questionText, answer, sourceChunks }: ChatMessageProps) {
  const isNoMatch = answer.status === 'no-match';

  return (
    <div style={{ marginBottom: 'var(--space-6)' }}>
      <div style={{ color: 'var(--text-primary)' }}>
        <span style={{ color: 'var(--accent)' }}>{'> '}</span>
        {questionText}
      </div>
      <div style={{ marginTop: 'var(--space-2)', color: 'var(--text-primary)' }}>
        <span style={{ color: isNoMatch ? 'var(--accent-amber)' : 'var(--accent)' }}>{'» '}</span>
        {isNoMatch ? (
          <span style={{ color: 'var(--text-muted)' }}>no relevant notes found for that question</span>
        ) : (
          <span>
            {answer.text}
            {answer.status === 'streaming' && <span className="cursor-blink">▊</span>}
          </span>
        )}
      </div>
      {answer.status === 'answered' && <SourceList chunks={sourceChunks} />}
    </div>
  );
}
