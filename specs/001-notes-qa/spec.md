# Feature Specification: Ask Questions Over Your Own Notes

**Feature Branch**: `001-notes-qa`

**Created**: 2026-07-30

**Status**: Draft

**Input**: User description: "A personal tool where I paste or upload my notes/documents into the app each session and ask natural-language questions about them, getting synthesized answers grounded in my own text. Must run entirely as static files hostable on GitHub Pages, fully offline-capable, with no server and no external API calls — all processing happens on-device in the browser."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ask a question about pasted notes (Priority: P1)

A user pastes a block of notes (or uploads a text file) into the app, then types a natural-language question. The app returns a synthesized answer drawn from the content they provided.

**Why this priority**: This is the entire value proposition of the tool. Without this flow working end-to-end, there is no product.

**Independent Test**: Paste a short block of text containing a specific fact, ask a question whose answer depends on that fact, and confirm the returned answer reflects it. Delivers standalone value even with no other features present.

**Acceptance Scenarios**:

1. **Given** a user has pasted a block of notes, **When** they submit a question related to that content, **Then** the app returns a natural-language answer that reflects information found in the notes.
2. **Given** a user has uploaded a text file instead of pasting, **When** they submit a question related to its content, **Then** the app behaves identically to the paste flow.
3. **Given** the app is still preparing itself for first use, **When** the user tries to ask a question, **Then** the app clearly communicates that it isn't ready yet rather than failing silently or answering incorrectly.

---

### User Story 2 - Verify an answer via its source passages (Priority: P2)

Alongside every answer, the user can see exactly which passage(s) from their notes were used to produce it, so they can verify accuracy rather than blindly trusting a generated answer.

**Why this priority**: Trust is the difference between a useful tool and a toy. Small on-device models can misstate things; visible sourcing lets the user self-correct.

**Independent Test**: Ask a question that has a clear answer in the notes, and confirm the exact originating passage(s) are viewable alongside the answer without needing to leave the answer view.

**Acceptance Scenarios**:

1. **Given** an answer has been generated, **When** the user views it, **Then** the specific source passage(s) it was grounded in are shown or easily revealed.
2. **Given** multiple passages contributed to an answer, **When** the user views sources, **Then** each contributing passage is distinguishable from the others.

---

### User Story 3 - Get an honest non-answer when nothing relevant exists (Priority: P3)

When a question has no meaningful support in the notes provided, the app tells the user that directly instead of inventing a plausible-sounding answer.

**Why this priority**: Prevents the tool from becoming actively misleading, which would be worse than being merely limited. Builds on Stories 1 and 2 rather than being required for a minimal demo.

**Independent Test**: Paste notes on one topic, ask a question about a completely unrelated topic, and confirm the app states no relevant information was found rather than fabricating an answer.

**Acceptance Scenarios**:

1. **Given** pasted notes contain no information relevant to a question, **When** the user submits that question, **Then** the app explicitly states that no relevant information was found.
2. **Given** the app has stated no relevant information was found, **When** the user reviews the response, **Then** no fabricated answer is presented alongside that statement.

---

### Edge Cases

- What happens when a user submits a question before pasting/uploading any notes?
- How does the system handle an extremely large paste (e.g., far beyond typical note length)?
- How does the system handle a question submitted while first-time setup (initial model preparation) is still in progress?
- What happens when the user's browser/device does not meet the technical requirements needed to run the tool?
- How does the system handle a vague question that loosely matches many unrelated passages?
- What happens if the user replaces their pasted notes mid-session and asks a new question — does the old content still influence answers?

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Users MUST be able to paste text directly into the app as notes/documents for the current session.
- **FR-002**: Users MUST be able to upload one or more plain-text-based files (e.g. `.txt`, `.md`) as an alternative to pasting.
- **FR-003**: Users MUST be able to submit natural-language questions about the notes/documents they've provided.
- **FR-004**: The system MUST return a synthesized natural-language answer grounded in the relevant parts of the provided notes, not a raw keyword search result list.
- **FR-005**: The system MUST show the specific source passage(s) it used to produce each answer.
- **FR-006**: The system MUST explicitly state when no notes are relevant to a question, rather than producing an answer anyway.
- **FR-007**: The system MUST be fully usable with no server component and no internet connection after initial one-time setup.
- **FR-008**: The system MUST NOT transmit note content or questions to any external service at any point.
- **FR-009**: The system MUST treat notes as belonging to the current session only — no requirement to persist note content across sessions.
- **FR-010**: The system MUST communicate progress during first-time setup so the user understands why they're waiting before they can ask their first question.
- **FR-011**: The system MUST clearly indicate when it is not yet ready to answer (e.g., still setting up) if the user attempts to ask a question early.

### Key Entities

- **Note/Document**: The raw pasted or uploaded text a user provides in a session; the source material questions are answered against.
- **Passage**: A retrievable segment of a note, small enough to be individually matched against a question and cited as a source.
- **Question**: A natural-language query the user submits about their notes.
- **Answer**: A synthesized response to a question, grounded in and traceable to one or more specific passages — or an explicit statement that no relevant passage exists.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first-time visitor can go from opening the app to receiving their first answer in under 2 minutes, including one-time setup.
- **SC-002**: A returning visitor can go from opening the app to receiving an answer in under 15 seconds.
- **SC-003**: Users can identify the exact source passage behind any answer in a single action, without leaving the answer view.
- **SC-004**: When notes contain no relevant information for a question, the tool communicates that clearly at least 95% of the time rather than producing an unsupported answer.
- **SC-005**: The tool remains fully functional with no network connection after the first successful visit.
- **SC-006**: A first-time user can successfully paste notes and receive a relevant answer without needing external instructions.

## Assumptions

- Single user, personal use — no accounts, sharing, authentication, or multi-user access control are required.
- Notes are provided fresh each session; persisting note content long-term across sessions is not required for v1 (it may be added later purely as a convenience).
- The user's device/browser meets the technical requirements needed to run in-browser AI processing (modern browser, sufficient memory/GPU access); devices that don't meet these requirements are out of scope for v1.
- Uploaded files are plain text-based formats; parsing of complex formats like PDF or Word documents is out of scope for v1.
- "Answering a question" means producing a synthesized natural-language response grounded in retrieved passages, not returning a raw list of search hits.
