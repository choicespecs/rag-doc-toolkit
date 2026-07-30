# UI Design Spec: Terminal Focus

**Feature**: [spec.md](./spec.md) | **Identity**: sharp, precise, focused | **Direction**: Terminal Focus

*A sharp instrument, not a soft assistant.* Dark, monospace-only interface inspired by a
well-crafted CLI tool wrapped in a browser tab. Chosen from three proposed directions
(Terminal Focus / Clean Slate / Blueprint) during brainstorming.

## 1. Design Tokens

```css
:root {
  /* Color */
  --bg: #0d1117;
  --surface: #161b22;
  --surface-hover: #1c2128;
  --border: #30363d;
  --border-focus: #39d353;
  --text-primary: #e6edf3;
  --text-muted: #8b949e;
  --text-dim: #484f58;
  --accent: #39d353;
  --accent-dim: #2ea043;
  --accent-amber: #d29922;
  --error: #f85149;

  /* Typography */
  --font-mono: 'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace;
  --text-xs: 0.75rem;
  --text-sm: 0.8125rem;
  --text-base: 0.9375rem;
  --text-lg: 1.125rem;
  --text-xl: 1.5rem;

  /* Spacing (4px base unit) */
  --space-1: 4px;  --space-2: 8px;  --space-3: 12px;
  --space-4: 16px; --space-6: 24px; --space-8: 32px; --space-12: 48px;

  /* Radius — near-zero, reinforces "sharp" */
  --radius: 2px;
  --radius-none: 0px;

  /* Shadow — minimal, used only for the rare elevated panel */
  --shadow-sm: 0 1px 2px rgba(0,0,0,0.4);
  --shadow-md: 0 4px 12px rgba(0,0,0,0.5);

  /* Motion */
  --transition-fast: 100ms ease;
  --transition-base: 150ms ease;
}
```

## 2. Typography System

- **Stack**: JetBrains Mono only, one family for everything — headers, body, labels,
  code. System monospace as last-resort fallback only.
- **Import**: bundled via `@fontsource/jetbrains-mono` (npm package, self-hosted static
  asset) — not a CDN link, so the app stays fully offline-capable per constitution
  Principle I.
- **Scale**: `xs` 12px (timestamps/labels) · `sm` 13px (source snippets, secondary text)
  · `base` 15px (body, input, answers) · `lg` 18px (section headers) · `xl` 24px (app
  title)
- **Weight roles**: 400 for all body/UI text, 500 for emphasis (buttons, active nav), 700
  reserved for the app title only. Hierarchy comes from color and size, not bold.

## 3. Component Inventory

Matches `plan.md`'s `src/` structure exactly:

- `App.tsx` — root layout, top-level state (notes, chunks, chat history, model status)
- `components/Header.tsx` — single-line header: app name + version tag
- `components/NotesInput.tsx` — paste/upload textarea, "embed" button, live chunk count
- `components/ModelLoader.tsx` — terminal-log style load sequence for embedding + LLM models
- `components/ChatPanel.tsx` — scrollable Q&A history
- `components/ChatMessage.tsx` — one turn; `>` prefix for questions, `»` prefix for answers, streamed
- `components/SourceList.tsx` — numbered retrieved-snippet list under an answer
- `components/QueryInput.tsx` — bottom-fixed terminal-prompt-style input
- `components/EmptyState.tsx` — pre-notes placeholder

## 4. Interaction Spec

- **Hover**: border shifts `--border` → `--accent-dim`, background shifts to
  `--surface-hover`, 100ms transition — no shadow/lift, stays flat.
- **Focus**: 1px solid `--accent` border, replacing the default outline. No glow or
  box-shadow.
- **Buttons**: flat; hover changes color only, never elevation.
- **Transitions**: everything uses `--transition-fast` (100ms) — snappy, not eased-and-soft.
- **Answer streaming**: character-by-character at ~30–40ms/char with a trailing blinking
  block cursor `▊`, reinforcing the terminal metaphor. Implements the `onToken` callback
  from `lib/llm.ts`'s `generateAnswer` contract.
- **Query input**: prompt-style `>` prefix, blinking cursor only animates while focused.

## 5. Empty & Loading States

- **Empty notes panel**: dim, centered text — `▸ paste notes to begin`. No illustration.
- **Model loading**: line-by-line terminal log as each stage completes:
  ```
  > initializing...
  > loading embedding model (23MB)... done
  > loading language model (900MB)... 64%
  ```
  Muted until complete, then flips to primary text with `done` in accent green.
- **No relevant matches**: `» no relevant notes found for that question` in muted text
  with an amber hint. This is the UI expression of `lib/llm.ts`'s `status: 'no-match'`
  path (constitution Principle IV / spec FR-006) — never a silently-skipped state.
