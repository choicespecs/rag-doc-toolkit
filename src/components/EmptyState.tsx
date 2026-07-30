export default function EmptyState() {
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'var(--text-dim)',
      }}
    >
      ▸ paste notes to begin
    </div>
  );
}
