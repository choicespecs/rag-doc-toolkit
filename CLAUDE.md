## Documentation

The documentation suite covers the architecture, data flow, design decisions, and security posture of rag-doc-toolkit. This refresh reflects substantial codebase changes: a two-pane UI layout, multi-file upload with auto-processing, asymmetric paste/upload UX, improved error handling, accessibility enhancements, and CSP hardening. The docs serve as a reference for understanding the system's structure, component interactions, and key trade-offs.

### Generated Docs

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — System overview, 12-component breakdown, two-pane layout (notes sidebar + chat area), tech stack (Transformers.js, WebLLM, Vite), directory structure, configuration, and external integrations.
- **[docs/FLOW.md](docs/FLOW.md)** — Data flow, 5 request lifecycles (bootstrap, file upload, paste, ask-question, start-over), 6 data models, 4 async flows with aria-live streaming, AnswerStatus error state, and error propagation patterns.
- **[docs/DESIGN.md](docs/DESIGN.md)** — 15 architectural decisions (including two-pane layout rationale, asymmetric file/paste UX, error handling patterns, CSP hardening, pinned embedding model revision, prompt-injection framing), 9 recurring patterns, 9 technical debt items, and constraint-driven choices.
- **[docs/SECURITY.md](docs/SECURITY.md)** — Client-only app (0 auth mechanisms), 3 input entry points, 9 security issues (5 medium, 4 low), input validation audit, secrets management, and CSP configuration.

### Documentation Conventions

- **TypeScript/TSDoc**: JSDoc and TSDoc comments document functions, components, interfaces, and types. Inline comments target non-obvious logic (relevance threshold gates, chunk overlap, streaming state updates).
- **Comment threshold**: Inline comments added selectively to code sections with algorithmic complexity or surprising behavior; routine logic left uncommented.

Generated/updated by the `documentation-writer` agent on 2026-07-30.
