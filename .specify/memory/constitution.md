<!--
Sync Impact Report
Version change: (template) → 1.0.0
Modified principles: n/a (initial ratification)
Added sections:
  - Core Principles: I. Zero-Backend, Static-Only; II. Client-Side ML Only;
    III. Session-Ephemeral Notes, Cached Models; IV. Honest Retrieval
    (NON-NEGOTIABLE); V. Simplicity & Learning Over Robustness
  - Design & Technology Constraints
  - Development Workflow
  - Governance
Removed sections: none
Templates requiring updates:
  - .specify/templates/plan-template.md ✅ reviewed, generically compatible, no edits required
  - .specify/templates/spec-template.md ✅ reviewed, generically compatible, no edits required
  - .specify/templates/tasks-template.md ✅ reviewed, generically compatible, no edits required
Follow-up TODOs: none
-->

# rag-doc-toolkit Constitution

## Core Principles

### I. Zero-Backend, Static-Only
The application MUST be deployable as a static file bundle (HTML/CSS/JS) to
GitHub Pages with no server-side code and no runtime calls to any
API or backend the project maintains. After the first page load — which
downloads and caches model weights — the app MUST remain fully usable
offline. Rationale: this is the core constraint that makes the project
viable as a zero-cost, zero-maintenance personal tool; any feature that
requires a server is out of scope by definition.

### II. Client-Side ML Only
All machine learning inference — embedding generation (Transformers.js) and
answer generation (WebLLM via WebGPU) — MUST execute entirely in the
visitor's own browser, on their own hardware. No document text, questions,
or embeddings are ever transmitted off-device. Rationale: preserves privacy
of personal notes by construction (nothing to leak, no service to trust)
and is a direct consequence of Principle I.

### III. Session-Ephemeral Notes, Cached Models
Pasted/uploaded notes are held in memory for the current session only; the
app MUST NOT require persistence of note content to function correctly
(optional local persistence, e.g. via localStorage/IndexedDB, MAY be added
later as a convenience but is never required). Model weights, by contrast,
MUST be cached in the browser (Cache API/IndexedDB) after first download so
that repeat visits skip re-downloading multi-hundred-megabyte files.
Rationale: matches the confirmed usage pattern (paste-and-ask, not a note
archive) while keeping the app fast after the first visit.

### IV. Honest Retrieval (NON-NEGOTIABLE)
When retrieved chunks have low similarity to the question, the app MUST say
so explicitly (e.g. "no relevant notes found for that question") rather
than prompting the model to generate a plausible-sounding answer anyway.
Sources used for an answer MUST always be shown alongside it. Rationale: a
small local model is easy to steer into confident-sounding hallucination;
for a personal knowledge tool, a visible "I don't know" is more useful than
a fabricated answer.

### V. Simplicity & Learning Over Robustness
Code favors small, readable, single-purpose modules over defensive or
production-grade engineering. There is no authentication, no
multi-tenancy, and no error handling for scenarios that cannot occur for a
single personal user on their own machine. Rationale: the stated priority
for this project is speed of building and depth of understanding, not
production hardening — every added abstraction or safeguard should be
justified by an actual failure mode, not a hypothetical one.

## Design & Technology Constraints

**Stack**: TypeScript + Vite + React. Transformers.js for embeddings.
WebLLM for generation (requires WebGPU). An in-memory array with cosine
similarity for the vector store — no external vector database.

**Visual identity**: The "Terminal Focus" design system MUST be respected
by all UI work — dark background (`#0d1117`), JetBrains Mono as the only
typeface, near-zero border radius, and a single green accent (`#39d353`)
used sparingly. Full token/spec details live in
`.specify/specs/<###>/design.md`. Generic, unstyled, or off-palette UI is
not acceptable.

## Development Workflow

Work proceeds in spec-kit order: constitution → spec → plan → tasks →
implement. No implementation code is written before the corresponding
tasks exist in `.specify/specs/<###>/tasks.md`. When a UI direction has
been designed, design tokens and global styles are implemented before any
feature logic, per the tokens-first rule in Step 8 of the brainstorming
workflow. Any feature that would require a backend, a database, or user
accounts is out of scope and requires a constitution amendment before
proceeding.

## Governance

This constitution supersedes ad hoc practice for this project. Amendments
are made by editing this file, incrementing the version per semantic
versioning (MAJOR: incompatible principle removal/redefinition; MINOR: new
principle or materially expanded guidance; PATCH: wording/clarification),
and recording a Sync Impact Report as an HTML comment at the top of the
file. As a single-maintainer personal project, amendments require only the
project owner's explicit approval before implementation proceeds.

**Version**: 1.0.0 | **Ratified**: 2026-07-30 | **Last Amended**: 2026-07-30
