/**
 * Application header with title and version.
 * Displays app name and version number.
 */
export default function Header() {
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
      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-dim)' }}>v0.1</span>
    </header>
  );
}
