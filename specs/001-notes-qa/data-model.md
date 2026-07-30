# Phase 1 Data Model: Ask Questions Over Your Own Notes

All entities are in-memory, session-scoped JS/TS objects — there is no database and
nothing is persisted by default (per constitution Principle III).

## Note

The raw text a user pastes or uploads in the current session.

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | Generated client-side (e.g. `crypto.randomUUID()`) |
| `rawText` | `string` | The full pasted or uploaded text |
| `sourceType` | `'paste' \| 'upload'` | How the text entered the app |
| `fileName` | `string \| undefined` | Present only when `sourceType === 'upload'` |
| `createdAt` | `number` | `Date.now()` timestamp, session-local |

## Chunk

A retrievable passage derived from a Note, per the chunking strategy in `research.md`.

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | Generated client-side |
| `noteId` | `string` | References the parent `Note.id` |
| `text` | `string` | The chunk's passage text (~150–250 words) |
| `embedding` | `Float32Array` | Output of the embedding model, normalized |
| `startOffset` / `endOffset` | `number` | Character offsets into the parent note's `rawText`, for potential future highlighting |

**Validation rules**: `text` must be non-empty after trimming; chunks with fewer than ~5
words are merged into an adjacent chunk rather than kept standalone (avoids meaningless
micro-chunks skewing retrieval).

## Question

A single natural-language query submitted by the user.

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | Generated client-side |
| `text` | `string` | The user's typed question |
| `embedding` | `Float32Array` | Computed on submit |
| `timestamp` | `number` | `Date.now()` |

## Answer

The system's response to a Question — either a generated answer or an explicit
no-match result (never both).

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | Generated client-side |
| `questionId` | `string` | References the originating `Question.id` |
| `status` | `'answered' \| 'no-match' \| 'streaming'` | `'no-match'` set by the relevance gate in `research.md` before generation ever runs |
| `text` | `string` | Generated answer text; empty when `status === 'no-match'` |
| `sourceChunkIds` | `string[]` | The Chunk IDs used as generation context; empty when `status === 'no-match'` |

**State transitions**: `streaming` → `answered` (tokens complete) or a Question never
reaches `streaming` at all and resolves straight to `no-match` if the relevance gate
fails, per FR-006.

## Relationships

```text
Note (1) ───< Chunk (many)
Question (1) ───1 Answer (1)
Answer (1) ───< Chunk (many, via sourceChunkIds — references, not ownership)
```
