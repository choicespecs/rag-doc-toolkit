interface ModelLoaderProps {
  embeddingProgress: number; // 0-1
  embeddingDone: boolean;
  generationProgress: number; // 0-1
  generationDone: boolean;
}

function statusLine(label: string, progress: number, done: boolean) {
  const pct = Math.round(progress * 100);
  return (
    <div style={{ color: done ? 'var(--text-primary)' : 'var(--text-muted)' }}>
      {'> '}
      {label}
      {done ? (
        <span style={{ color: 'var(--accent)' }}>... done</span>
      ) : (
        <span>... {pct}%</span>
      )}
    </div>
  );
}

export default function ModelLoader({
  embeddingProgress,
  embeddingDone,
  generationProgress,
  generationDone,
}: ModelLoaderProps) {
  return (
    <div
      style={{
        padding: 'var(--space-6)',
        fontSize: 'var(--text-sm)',
        lineHeight: 1.8,
        borderBottom: '1px solid var(--border)',
      }}
    >
      <div style={{ color: 'var(--text-muted)' }}>{'> initializing...'}</div>
      {statusLine('loading embedding model (23MB)', embeddingProgress, embeddingDone)}
      {statusLine('loading language model (900MB)', generationProgress, generationDone)}
    </div>
  );
}
