/**
 * Client-side input bounds enforced to prevent a pasted/uploaded document from
 * freezing the tab (self-inflicted DoS — there's no other victim in this single-user,
 * client-only app, but an unbounded paste/upload can still make the app unusable).
 * See docs/SECURITY.md §8, issues 1 and 2 for rationale and tuning notes.
 */

/** Maximum number of characters allowed in a single paste. */
export const MAX_PASTE_CHARS = 200_000;

/** Maximum number of characters allowed in a single question query. */
export const MAX_QUESTION_CHARS = 2_000;

/** Maximum file size in bytes (5 MB) for a single uploaded file. */
export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

/** Maximum number of files allowed per upload. */
export const MAX_FILES_PER_UPLOAD = 20;

/** File extensions allowed for upload. Only plaintext and markdown. */
export const ALLOWED_FILE_EXTENSIONS = ['.txt', '.md'];
