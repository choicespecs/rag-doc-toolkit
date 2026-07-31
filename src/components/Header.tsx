/**
 * Props for Header component.
 * @property canStartOver - Whether there's any ingested content or conversation to clear
 * @property onStartOver - Callback to reset all documents, chat history, and the vector store
 */
interface HeaderProps {
  canStartOver: boolean;
  onStartOver: () => void;
}

/**
 * Application header with title, version, and a "start over" control.
 * The start-over button only appears once there's actually something to clear.
 */
export default function Header({ canStartOver, onStartOver }: HeaderProps) {
  return (
    <header
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        padding: 'var(--space-4) var(--space-6)',
        borderBottom: '1px solid var(--border)',
      }}
    >
      <span style={{ fontSize: 'var(--text-xl)', fontWeight: 700 }}>rag-doc-toolkit</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
        {canStartOver && (
          <button type="button" onClick={onStartOver} style={{ fontSize: 'var(--text-xs)' }}>
            ↺ start over
          </button>
        )}
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-dim)' }}>v0.1</span>
      </div>
    </header>
  );
}
