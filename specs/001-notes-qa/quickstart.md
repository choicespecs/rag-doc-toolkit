# Quickstart: Validating "Ask Questions Over Your Own Notes"

## Prerequisites

- Node.js (LTS) and npm installed
- A recent Chrome or Edge browser (WebGPU support required for generation)

## Setup

```bash
npm install
npm run dev
```

Open the printed local URL in Chrome/Edge.

## Validation Scenario 1 — Core Q&A flow (User Story 1, P1)

1. Paste a short block of text into the notes input containing one specific, checkable
   fact (e.g., a paragraph mentioning "the cache TTL was set to 5 minutes").
2. Click "Embed" and wait for the model-load sequence to complete (first run only; watch
   the terminal-log progress in `ModelLoader`).
3. Type a question whose answer depends on that fact (e.g., "what TTL did I choose for
   the cache?").
4. **Expected**: A generated answer appears that reflects the fact from step 1.
5. Reload the page, repeat steps 3–4 without re-pasting anything new.
   **Expected**: model load is near-instant (cached), consistent with SC-002.

## Validation Scenario 2 — Source verification (User Story 2, P2)

1. With the same notes/question from Scenario 1, locate the source list under the answer.
2. **Expected**: the exact passage containing the fact is shown, in one click/toggle,
   without leaving the answer view.

## Validation Scenario 3 — Honest no-match (User Story 3, P3)

1. Using the same pasted notes, ask a question about something entirely unrelated (e.g.,
   if the notes are about caching, ask "what did I write about gardening?").
2. **Expected**: the app responds with an explicit no-relevant-notes message (per
   `design.md`'s empty-state spec) and does **not** produce a fabricated answer.

## Validation Scenario 4 — Not-ready state

1. Reload the page and, before the model-load sequence finishes, attempt to submit a
   question immediately.
2. **Expected**: the app clearly indicates it isn't ready yet (FR-011) rather than
   failing silently or hanging.

## Static build verification

```bash
npm run build
npm run preview
```

- **Expected**: the app works identically served from the built `dist/` output as static
  files — this is the same artifact GitHub Pages will serve, so this step is the
  closest local proxy for "does this actually work as a static site."
- Confirm in the browser Network tab that, after the first model download, a full page
  reload issues no new large downloads (cache is being hit).

## Out of scope for this quickstart

- Cross-browser/non-WebGPU fallback behavior (tracked as a known constraint, not a bug,
  per the Assumptions section of `spec.md`).
- Automated end-to-end testing of model output quality — this is verified manually per
  the scenarios above, per the Testing strategy in `plan.md`.
