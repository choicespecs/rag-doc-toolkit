import { useState } from 'react';
import type { Chunk } from '../types';

/**
 * Props for SourceList component.
 * @property chunks - Retrieved chunks that supported the answer
 */
interface SourceListProps {
  chunks: Chunk[];
}

/**
 * Displays a collapsible list of source chunks that were used to generate the answer.
 * Shows a count of sources and expands/collapses to reveal chunk text and source labels.
 * Returns null if no chunks are provided.
 */
export default function SourceList({ chunks }: SourceListProps) {
  const [expanded, setExpanded] = useState(false);

  // Don't render anything if no sources were found
  if (chunks.length === 0) return null;

  return (
    <div style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
      <button type="button" onClick={() => setExpanded((v) => !v)} style={{ color: 'var(--text-muted)' }}>
        {expanded ? '⌃' : '⌄'} {chunks.length} source{chunks.length === 1 ? '' : 's'}
      </button>
      {expanded && (
        <div style={{ marginTop: 'var(--space-2)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          {chunks.map((chunk, i) => (
            <div
              key={chunk.id}
              style={{
                padding: 'var(--space-3)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
              }}
            >
              [{i + 1}] <span style={{ color: 'var(--text-dim)' }}>({chunk.sourceLabel})</span> {chunk.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
