import { useRef, useState } from 'react';

interface NotesInputProps {
  disabled: boolean;
  chunkCount: number;
  onEmbed: (rawText: string) => void;
}

export default function NotesInput({ disabled, chunkCount, onEmbed }: NotesInputProps) {
  const [text, setText] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const embed = (value: string) => {
    onEmbed(value);
    setCollapsed(true);
  };

  const handleEmbedClick = () => {
    if (!text.trim()) return;
    embed(text);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fileText = await file.text();
    setText(fileText);
    embed(fileText);
    e.target.value = '';
  };

  if (collapsed) {
    return (
      <section
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: 'var(--space-3) var(--space-6)',
          borderBottom: '1px solid var(--border)',
          fontSize: 'var(--text-sm)',
        }}
      >
        <span style={{ color: 'var(--text-muted)' }}>
          <span style={{ color: 'var(--accent)' }}>✓</span> notes embedded — N={chunkCount} chunks
        </span>
        <button type="button" onClick={() => setCollapsed(false)}>
          edit notes
        </button>
      </section>
    );
  }

  return (
    <section style={{ padding: 'var(--space-6)', borderBottom: '1px solid var(--border)' }}>
      <div style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>
        ▸ paste notes
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={disabled}
        placeholder="paste your notes here..."
        rows={5}
        style={{ width: '100%', padding: 'var(--space-3)', resize: 'vertical' }}
      />
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: 'var(--space-3)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <button type="button" disabled={disabled} onClick={() => fileInputRef.current?.click()}>
            upload file
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-dim)' }}>
            N={chunkCount} chunks
          </span>
        </div>
        <button type="button" disabled={disabled || !text.trim()} onClick={handleEmbedClick}>
          embed ›
        </button>
      </div>
    </section>
  );
}
