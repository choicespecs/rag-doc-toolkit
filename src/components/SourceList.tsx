import { useState } from 'react';
import type { Chunk } from '../types';

interface SourceListProps {
  chunks: Chunk[];
}

export default function SourceList({ chunks }: SourceListProps) {
  const [expanded, setExpanded] = useState(false);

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
              [{i + 1}] {chunk.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
