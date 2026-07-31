/** Input bounds enforced client-side to prevent a pasted/uploaded document from
 * freezing the tab (self-inflicted DoS — there's no other victim in this single-user,
 * client-only app, but an unbounded paste/upload can still make the app unusable).
 * See docs/SECURITY.md §8, issues 1 and 2. */
export const MAX_PASTE_CHARS = 200_000;
export const MAX_QUESTION_CHARS = 2_000;
export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES_PER_UPLOAD = 20;
export const ALLOWED_FILE_EXTENSIONS = ['.txt', '.md'];
