import { useState } from 'react';
import { MAX_QUESTION_CHARS } from '../lib/limits';

/**
 * Props for QueryInput component.
 * @property disabled - Whether input is disabled (while models load or no documents ingested)
 * @property placeholder - Placeholder text describing why input is disabled (if applicable)
 * @property onSubmit - Callback when user submits a question
 */
interface QueryInputProps {
  disabled: boolean;
  placeholder: string;
  onSubmit: (question: string) => void;
}

/**
 * Text input for user questions. Supports Enter key submission.
 * Displays contextual placeholder messages based on disabled state.
 * Submits trimmed input and clears the field on success.
 */
export default function QueryInput({ disabled, placeholder, onSubmit }: QueryInputProps) {
  const [value, setValue] = useState('');

  /**
   * Validates and submits the question. Clears the input on success.
   * Ignored if input is empty, disabled, or submission is in progress.
   */
  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSubmit(trimmed);
    setValue('');
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-3) var(--space-4)',
        borderTop: '1px solid var(--border)',
      }}
    >
      <span style={{ color: 'var(--accent)' }}>{'>'}</span>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
        }}
        disabled={disabled}
        placeholder={placeholder}
        maxLength={MAX_QUESTION_CHARS}
        style={{ flex: 1, border: 'none', background: 'transparent', padding: 'var(--space-2) 0' }}
      />
    </div>
  );
}
