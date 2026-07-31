import { useRef, useState } from 'react';
import type { DocumentSummary } from '../types';
import { ALLOWED_FILE_EXTENSIONS, MAX_FILES_PER_UPLOAD, MAX_FILE_SIZE_BYTES, MAX_PASTE_CHARS } from '../lib/limits';

/**
 * Props for NotesInput component.
 * @property disabled - Whether input controls are disabled (while models are loading)
 * @property documents - List of currently ingested documents
 * @property ingestError - Error from a failed ingestion pipeline call (embedding, etc.),
 *   as opposed to `error` below which is local input validation before submission
 * @property onProcessPaste - Callback when user submits pasted text
 * @property onUploadFiles - Callback when user selects files to upload
 */
interface NotesInputProps {
  disabled: boolean;
  documents: DocumentSummary[];
  ingestError: string | null;
  onProcessPaste: (rawText: string) => void;
  onUploadFiles: (files: { name: string; text: string }[]) => void;
}

/** Shared styling for both local-validation and pipeline-ingestion error messages. */
function ErrorBox({ message }: { message: string }) {
  return (
    <div
      style={{
        marginBottom: 'var(--space-4)',
        padding: 'var(--space-3)',
        border: '1px solid var(--error)',
        color: 'var(--error)',
        fontSize: 'var(--text-sm)',
      }}
    >
      ⚠ {message}
    </div>
  );
}

/**
 * Validates file count, extension, and size against limits defined in lib/limits.ts.
 * Prevents uploading too many files, unsupported formats, or oversized files that could
 * freeze the embedding pipeline.
 *
 * @param files - Files to validate
 * @returns Error message string if validation fails, null if all files pass
 */
function validateFiles(files: File[]): string | null {
  if (files.length > MAX_FILES_PER_UPLOAD) {
    return `too many files — max ${MAX_FILES_PER_UPLOAD} per upload`;
  }
  for (const file of files) {
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!ALLOWED_FILE_EXTENSIONS.includes(ext)) {
      return `"${file.name}" isn't a ${ALLOWED_FILE_EXTENSIONS.join('/')} file`;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return `"${file.name}" is too large — max ${MAX_FILE_SIZE_BYTES / (1024 * 1024)}MB per file`;
    }
  }
  return null;
}

/**
 * Sidebar component for document ingestion.
 * Provides: a document list, a file upload button, and a textarea for pasting notes.
 * All input is disabled until models finish loading.
 */
export default function NotesInput({ disabled, documents, ingestError, onProcessPaste, onUploadFiles }: NotesInputProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /**
   * Validates and submits the pasted text. Clears the textarea on success.
   * Ignored if text is empty or input is disabled.
   */
  const handleProcessClick = () => {
    if (!text.trim()) return;
    if (text.length > MAX_PASTE_CHARS) {
      setError(
        `pasted text is too long — max ${MAX_PASTE_CHARS.toLocaleString()} characters (currently ${text.length.toLocaleString()})`,
      );
      return;
    }
    setError(null);
    onProcessPaste(text);
    setText('');
  };

  /**
   * Handles file selection from the hidden file input.
   * Validates file count/size/extension before reading, then calls onUploadFiles
   * with name/text pairs. Resets the file input after processing.
   *
   * @param e - Input change event from the hidden file input
   */
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    const validationError = validateFiles(files);
    if (validationError) {
      setError(validationError);
      e.target.value = '';
      return;
    }

    setError(null);
    const read = await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })));
    onUploadFiles(read);
    e.target.value = '';
  };

  return (
    <section style={{ padding: 'var(--space-6)' }}>
      {documents.length > 0 && (
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>
            ▸ documents
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
            {documents.map((doc) => (
              <div key={doc.id} style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                <span style={{ color: 'var(--accent)' }}>✓</span> {doc.label} — {doc.chunkCount} chunks
              </div>
            ))}
          </div>
        </div>
      )}

      {error && <ErrorBox message={error} />}
      {ingestError && <ErrorBox message={ingestError} />}

      <div style={{ marginBottom: 'var(--space-6)' }}>
        <div style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>
          ▸ upload files
        </div>
        {/* File selection auto-processes immediately upon selection, unlike paste which requires an explicit button click */}
        <button type="button" disabled={disabled} onClick={() => fileInputRef.current?.click()} style={{ width: '100%' }}>
          choose files ›
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept={ALLOWED_FILE_EXTENSIONS.join(',')}
          multiple
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-dim)', marginTop: 'var(--space-2)' }}>
          up to {MAX_FILES_PER_UPLOAD} files, {MAX_FILE_SIZE_BYTES / (1024 * 1024)}MB each
        </div>
      </div>

      <div>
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
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-dim)', marginTop: 'var(--space-2)' }}>
          {text.length.toLocaleString()} / {MAX_PASTE_CHARS.toLocaleString()} characters
        </div>
        {/* Explicit button required for paste (unlike file upload) so user can verify content before ingesting */}
        <button
          type="button"
          disabled={disabled || !text.trim()}
          onClick={handleProcessClick}
          style={{ width: '100%', marginTop: 'var(--space-3)' }}
        >
          process notes ›
        </button>
      </div>
    </section>
  );
}
