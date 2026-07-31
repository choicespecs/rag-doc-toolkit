## Documentation

The documentation suite covers the architecture, data flow, design decisions, and security posture of rag-doc-toolkit. These docs are intended as a reference for understanding the system's structure, component interactions, and key trade-offs.

### Generated Docs

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — System overview, component breakdown, tech stack (Transformers.js, WebLLM, Vite), directory structure, configuration, and external integrations.
- **[docs/FLOW.md](docs/FLOW.md)** — Data flow diagrams, request lifecycles (app bootstrap, note ingestion, question-answering with streaming), state management, async flows, and error propagation patterns.
- **[docs/DESIGN.md](docs/DESIGN.md)** — Architectural decisions (8 key ADRs including zero-backend, dual-runtime ML split, honest-retrieval gate), recurring patterns, constraint-driven choices, and identified technical debt.
- **[docs/SECURITY.md](docs/SECURITY.md)** — Authentication/authorization scope, input validation audit (3 entry points), secrets management, and 8 security issues flagged (5 Medium, 3 Low).

### Documentation Conventions

- **TypeScript/TSDoc**: JSDoc and TSDoc comments document functions, components, interfaces, and types. Inline comments target non-obvious logic (relevance threshold gates, chunk overlap, streaming state updates).
- **Comment threshold**: Inline comments added selectively to code sections with algorithmic complexity or surprising behavior; routine logic left uncommented.

Generated/updated by the `documentation-writer` agent on 2026-07-30.
