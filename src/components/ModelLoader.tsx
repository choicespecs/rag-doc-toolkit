/**
 * Props for ModelLoader component.
 * @property embeddingProgress - Embedding model download progress (0-1)
 * @property embeddingDone - Whether embedding model has finished loading
 * @property generationProgress - Generation model download progress (0-1)
 * @property generationDone - Whether generation model has finished loading
 * @property loadError - Error message if model loading failed, or null
 */
interface ModelLoaderProps {
  embeddingProgress: number; // 0-1
  embeddingDone: boolean;
  generationProgress: number; // 0-1
  generationDone: boolean;
  loadError: string | null;
}

/**
 * Renders a single model loading status line.
 *
 * @param label - Display label for the model (e.g., "loading embedding model")
 * @param progress - Progress value between 0 and 1
 * @param done - Whether loading is complete
 * @returns A styled status line showing percentage or "done" message
 */
function statusLine(label: string, progress: number, done: boolean) {
  // Clamp to [0, 100] — some progress events can transiently overshoot 100%.
  const pct = Math.min(100, Math.max(0, Math.round(progress * 100)));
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

/**
 * Displays model initialization progress with separate lines for embedding and generation models.
 * Shows download progress percentages or "done" status for each model, or an error line if
 * loading failed.
 */
export default function ModelLoader({
  embeddingProgress,
  embeddingDone,
  generationProgress,
  generationDone,
  loadError,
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
      {loadError && (
        <div style={{ color: 'var(--error)' }}>
          {'> '}model loading failed: {loadError}
        </div>
      )}
    </div>
  );
}
