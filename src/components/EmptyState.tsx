/**
 * Props for EmptyState component.
 * @property hasDocuments - Whether any documents have been ingested
 */
interface EmptyStateProps {
  hasDocuments: boolean;
}

/**
 * Displays a placeholder message when no conversation turns exist.
 * Message varies based on whether documents have been uploaded:
 * - No documents: "paste or upload notes to begin"
 * - Has documents: "ask a question below to get started"
 */
export default function EmptyState({ hasDocuments }: EmptyStateProps) {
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
      {hasDocuments ? '▸ ask a question below to get started' : '▸ paste or upload notes to begin'}
    </div>
  );
}
