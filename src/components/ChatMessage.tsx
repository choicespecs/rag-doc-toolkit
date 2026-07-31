import type { Answer, Chunk } from '../types';
import SourceList from './SourceList';

/**
 * Props for ChatMessage component.
 * @property questionText - The user's question text
 * @property answer - The answer object with status, text, and source chunk references
 * @property sourceChunks - Retrieved chunks that supported the answer
 */
interface ChatMessageProps {
  questionText: string;
  answer: Answer;
  sourceChunks: Chunk[];
}

/**
 * Renders a single Q&A turn in the conversation.
 * Displays the question prompt, answer text (with streaming cursor if still generating),
 * and a collapsible source list if the answer was successfully answered.
 * Shows warning color if no relevant sources were found, error color if the pipeline failed.
 */
export default function ChatMessage({ questionText, answer, sourceChunks }: ChatMessageProps) {
  const isNoMatch = answer.status === 'no-match';
  const isError = answer.status === 'error';

  // Prefix color signals answer status: red for error, amber for no-match, green for success
  const prefixColor = isError ? 'var(--error)' : isNoMatch ? 'var(--accent-amber)' : 'var(--accent)';

  return (
    <div style={{ marginBottom: 'var(--space-6)' }}>
      <div style={{ color: 'var(--text-primary)' }}>
        <span style={{ color: 'var(--accent)' }}>{'> '}</span>
        {questionText}
      </div>
      {/* aria-live="polite" announces answer text changes to screen readers; aria-atomic="true" reads the full answer div each time, not just deltas */}
      <div style={{ marginTop: 'var(--space-2)', color: 'var(--text-primary)' }} aria-live="polite" aria-atomic="true">
        <span style={{ color: prefixColor }}>{'» '}</span>
        {isNoMatch ? (
          <span style={{ color: 'var(--text-muted)' }}>no relevant notes found for that question</span>
        ) : isError ? (
          <span style={{ color: 'var(--error)' }}>something went wrong: {answer.text}</span>
        ) : (
          <span>
            {answer.text}
            {/* cursor-blink animates only if prefers-reduced-motion is not set (see tokens.css @media query) */}
            {answer.status === 'streaming' && <span className="cursor-blink">▊</span>}
          </span>
        )}
      </div>
      {answer.status === 'answered' && <SourceList chunks={sourceChunks} />}
    </div>
  );
}
