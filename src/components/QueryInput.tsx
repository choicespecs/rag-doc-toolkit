import { useState } from 'react';

interface QueryInputProps {
  disabled: boolean;
  placeholder: string;
  onSubmit: (question: string) => void;
}

export default function QueryInput({ disabled, placeholder, onSubmit }: QueryInputProps) {
  const [value, setValue] = useState('');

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
        style={{ flex: 1, border: 'none', background: 'transparent', padding: 'var(--space-2) 0' }}
      />
    </div>
  );
}
