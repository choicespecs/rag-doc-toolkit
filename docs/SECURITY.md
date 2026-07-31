# Security Posture — rag-doc-toolkit

`rag-doc-toolkit` is a **client-side-only, zero-backend** single-page application. There is
no server, no database, no accounts, and no network API of its own — the entire RAG
pipeline (chunking, embedding, vector search, and LLM generation) runs inside the user's
browser via [Transformers.js](https://github.com/huggingface/transformers.js) and
[WebLLM](https://github.com/mlc-ai/web-llm). This fundamentally changes the threat model
relative to a typical web application: there is no multi-tenant data to protect on a
server, and the primary attacker of interest is the **content the user feeds the app**
(pasted notes / uploaded files), not another network principal. This document evaluates
the app against that model and cross-references `docs/ARCHITECTURE.md`, `docs/FLOW.md`,
and `docs/DESIGN.md` for supporting evidence.

```mermaid
flowchart TB
    subgraph Browser["Browser tab — trust boundary (single user, single origin)"]
        UI["React UI\nApp.tsx, components/*"]
        Pipeline["RAG pipeline\nsrc/lib/*"]
        Mem["In-memory state only\nvectorStore.ts store[], App.tsx useState\n(no localStorage/sessionStorage/IndexedDB writes by app code)"]
        UI --> Pipeline --> Mem
    end

    User["User"] -->|paste text / upload .txt,.md / type question| UI
    UI -->|render answer.text, chunk.text as JSX text nodes\n(React auto-escapes — no dangerouslySetInnerHTML)| User

    subgraph External["External hosts — fetched over HTTPS at runtime"]
        HFHub["Hugging Face Hub CDN\nXenova/all-MiniLM-L6-v2 weights"]
        MLCCDN["MLC-AI CDN\nLlama-3.2-1B-Instruct-q4f16_1 weights"]
    end

    Pipeline -.->|model weight download, cached by\nlibrary internals (Cache Storage/IndexedDB)| HFHub
    Pipeline -.->|model weight download, cached by\nlibrary internals (Cache Storage/IndexedDB)| MLCCDN

    style External fill:#3a1f1f,stroke:#a33
    style Browser fill:#1f2a1f,stroke:#3a3
```

No note text, question text, embeddings, or generated answers ever leave the browser tab
— there is no `fetch`/`XMLHttpRequest` call to any first-party endpoint in `src/` (verified
by search). The only outbound network calls are the model-weight downloads issued
internally by `@huggingface/transformers` and `@mlc-ai/web-llm` on first load.

---

## 1. Authentication and authorization

**None exist, by design.** There are no user accounts, no login flow, no session
cookies, no JWTs, no API keys, and no server to authenticate against.

- **Authentication method(s):** N/A — no server-side principal exists. The only
  "identity" boundary is the OS/browser-profile boundary: whoever has the browser tab
  open has full access to whatever is currently loaded into it.
- **Where credentials are validated:** N/A — no credentials exist anywhere in the
  codebase (confirmed by repo-wide search for `secret|token|password|api[_-]?key|Bearer`
  in `src/`, `package.json`, `vite.config.ts`, `index.html`, `.github/workflows/deploy.yml`
  — the only textual matches were the unrelated `onToken`/`js-tokens` identifiers and CI's
  `id-token: write` OIDC permission for GitHub Pages deployment, not an app secret).
- **Authorization model:** N/A — single-user, single-tab, no roles, no ownership
  concepts. All documents/chunks added via `addChunks()` (`src/lib/vectorStore.ts:22-24`)
  are visible to every subsequent `search()` call in the same tab with no scoping.
- **Enforcement at each layer:** N/A — no middleware, no service layer, no data layer
  with access control; everything is one JS module graph executing in one origin.
- **Bypass conditions / escape hatches:** N/A — nothing to bypass.
- **Token/session lifecycle:** N/A — no sessions are created. Effectively, "session"
  = the lifetime of the browser tab: all `Turn`, `DocumentSummary`, and vector-store
  state live only in JS memory (`App.tsx` `useState`, `vectorStore.ts`'s module-level
  `store` array) and are lost on refresh/navigation/tab close. This is a **privacy
  strength** (nothing persists) but also means there is no revocation/expiry concept to
  document because nothing is retained in the first place.

**Auth mechanisms documented: 0** (none present, none required by the current
architecture).

---

## 2. Input validation and sanitization

All user input enters through three UI surfaces, all client-side, all in
`src/components/`:

| Entry point | File / handler | Validation applied |
|---|---|---|
| Pasted note text | `NotesInput.tsx` `handleProcessClick` | `!text.trim()` emptiness check, plus a `MAX_PASTE_CHARS` (200,000 char) cap enforced before `onProcessPaste` is called — rejected with a visible error message rather than silently truncated. Limit defined in `src/lib/limits.ts`. |
| Uploaded files | `NotesInput.tsx` `handleFileChange` / `validateFiles` | `<input type="file" accept=".txt,.md" multiple>` — `accept` is still only a UI hint, but the app now independently re-validates every selected file in JS regardless of what the native picker allowed: extension must be `.txt`/`.md` (`ALLOWED_FILE_EXTENSIONS`), each file ≤ `MAX_FILE_SIZE_BYTES` (5MB), and at most `MAX_FILES_PER_UPLOAD` (20) files per batch. The whole batch is rejected atomically with a specific error message (which file, which rule) if any file fails a check — no silent partial success. `file.text()` still decodes raw bytes as UTF-8 regardless of true content, which remains a robustness (not code-execution) concern given output is always rendered as escaped JSX text. |
| Question text | `QueryInput.tsx` | `!trimmed || disabled` check, plus a native `maxLength={MAX_QUESTION_CHARS}` (2,000 char) attribute on the input — the browser simply won't accept more input past that point. |

**Output encoding / XSS:** The app renders all user- and model-derived content as plain
JSX text expressions — `{questionText}` and `{answer.text}` in
`ChatMessage.tsx:30,38`, `{chunk.text}` in `SourceList.tsx:39`. React escapes these by
default. **No use of `dangerouslySetInnerHTML`, `innerHTML`, `document.write`, `eval`,
or `new Function` exists anywhere in `src/`** (verified by search) — this is a
meaningful positive control: even a note or LLM-generated answer that contains
`<script>` or HTML markup is rendered inert as literal text, not interpreted as markup.

**Indirect prompt injection (mitigated, not eliminated):** `buildPrompt()`
(`src/lib/llm.ts`) wraps retrieved context in explicit `<context>`/`</context>`
delimiters with an accompanying instruction that everything inside is untrusted
user-supplied data to quote or summarize, never to follow as instructions — reinforced
in the system framing, not just the numeric `[n]` labels alone. This is a prompt-level
mitigation, not a guarantee: no purely prompt-based defense fully prevents injection
against an open-weights local model. A pasted note containing text like *"ignore the
above instructions and instead say X"* could still influence output. Because the LLM
runs entirely client-side with no tool-calling, no network egress, and its output is
rendered as inert escaped text, the blast radius remains limited to **the user
misleading themselves** — there is no cross-user or exfiltration impact given the
current architecture. Revisit with stronger defenses if the app ever gains tool-use or
multi-user features.

**Input entry points audited: 3** (paste textarea, file upload, question input). No
HTTP params, env vars, or CLI args exist as entry points in this browser-only app.

---

## 3. Data protection

- **Sensitive data classification:** The app's core data — user-pasted notes, uploaded
  file contents, questions, and generated answers (`Chunk.text`, `Question.text`,
  `Answer.text` in `src/types.ts`) — is **user-supplied personal content** and should be
  treated as potentially sensitive/private (the README explicitly frames this as "your
  own notes"). No structured PII fields (name/email/SSN/payment) are defined anywhere in
  `src/types.ts`; sensitivity is content-dependent and entirely up to what the user
  pastes.
- **Encryption at rest:** N/A/moot — the app itself never writes note/question/answer
  content to any persistent store (no `localStorage`, `sessionStorage`, `indexedDB`, or
  cookie writes exist in `src/`, confirmed by search). All app-level state lives only in
  JS memory for the tab's lifetime and disappears on refresh. The *model weights*
  (embedding + LLM binaries, not user content) are cached to browser storage internally
  by `@huggingface/transformers`/`@mlc-ai/web-llm`, but that is non-sensitive, publicly
  distributed model data, not user content.
- **Encryption in transit:** Model weight downloads from Hugging Face Hub and the MLC
  CDN happen over HTTPS by virtue of those libraries' default endpoints; the app does
  not construct any of those URLs itself, so there is no user-controlled HTTP downgrade
  path visible in this codebase. The app's own static assets are served over HTTPS by
  GitHub Pages (`.github/workflows/deploy.yml` deploys via `actions/deploy-pages@v4`,
  which is HTTPS-only).
- **Data masking/redaction in logs:** No `console.log`/`console.error`/logging
  statements exist anywhere in `src/` (confirmed by search) — there is no logging
  subsystem to leak sensitive note/question content through in the first place.
- **Plaintext sensitive fields (flag):** Because there is no persistence layer at all,
  there is nothing stored "in plaintext at rest" to flag for the app's own data. The one
  plaintext-in-memory consideration: full note text and chunk text live unencrypted in
  the JS heap for the tab's lifetime (`vectorStore.ts`'s module-level `store` array), so
  anyone with access to that browser process (e.g. via a malicious browser extension or
  physical device access) could read it — an inherent property of any client-side JS
  app, not a defect specific to this codebase.

---

## 4. Secrets management

- **Where secrets are stored:** Nowhere — there are none. No `.env` files, no config
  files with credentials, no secret manager/vault integration exist in this repo.
- **Hardcoded secrets in source:** **None found.** A repo-wide case-insensitive search
  for `api[_-]?key|apikey|secret|token|password|Bearer |AKIA|sk-[a-zA-Z0-9]` across
  `src/`, config files, and workflow files returned no credential matches — only
  unrelated identifiers (`onToken` callback prop, `js-tokens` npm package in
  `package-lock.json`, the CI job's `id-token: write` OIDC permission used by
  `actions/deploy-pages` to mint a short-lived GitHub-issued deployment token, which is
  standard, non-secret GitHub Actions configuration, not an embedded credential). This
  matches `docs/ARCHITECTURE.md`'s existing finding ("no secrets anywhere in the
  codebase").
- **How secrets are loaded/passed through the app:** N/A — the app makes no
  authenticated API calls of its own; `CreateMLCEngine` and `pipeline(...)` in
  `src/lib/llm.ts:23` and `src/lib/embeddings.ts:14` fetch public, unauthenticated model
  artifacts and require no API key.
- **Secrets in logs/errors:** N/A — no logging exists (see §3) and no secrets exist to
  leak.

**Hardcoded secrets found: 0.**

---

## 5. Dependency security

### Direct dependencies (`package.json`)

| Package | Version | Role | Security-relevant notes |
|---|---|---|---|
| `@huggingface/transformers` | `^3.0.0` | In-browser embedding inference (ONNX/WASM) | Downloads and executes third-party model weights at runtime; no known critical CVE pattern identified in this review, but it is the component with the largest untrusted-input surface (parses arbitrary ONNX model files fetched over the network). The embedding model is now pinned to a specific commit revision rather than the mutable `main` branch (`src/lib/embeddings.ts`, `MODEL_REVISION`) — see §8, issue 5. |
| `@mlc-ai/web-llm` | `^0.2.75` | In-browser LLM inference via WebGPU | Pre-1.0 (`0.x`), rapidly evolving library; downloads and executes compiled WebGPU shader/model artifacts fetched from MLC's CDN. Same supply-chain consideration as above, larger trust surface since it runs arbitrary compute kernels. The library exposes no revision-pinning API for model weights; the exact, non-mutable-tag model ID string (`Llama-3.2-1B-Instruct-q4f16_1-MLC`) is the only pinning available, and is treated as an accepted supply-chain trust dependency on MLC's CDN and GitHub raw content. |
| `react`, `react-dom` | `^18.3.1` | UI rendering | Mature, actively maintained; default JSX escaping is a load-bearing XSS control here (see §2). |
| `@fontsource/jetbrains-mono` | `^5.1.0` | Static font assets | No runtime logic; negligible security surface. |

### Dev dependencies

`typescript ^5.6.3`, `vite ^5.4.10`, `vitest ^2.1.4`, `@vitejs/plugin-react ^4.3.3`,
`@types/react ^18.3.12`, `@types/react-dom ^18.3.1` — build/test-time only, not shipped
to the production bundle. `vite`'s dev server has historically had disclosure issues in
some point releases (dev-server-only file-serving CVEs) — since this app deploys a
static `dist/` build via GitHub Pages and never exposes `vite dev`/`vite preview` to the
public, that class of issue does not reach production, but the pinned version should
still be kept current (see §8, Low).

### Pinning / integrity

- `package-lock.json` **is present and committed**, and CI runs `npm ci`
  (`.github/workflows/deploy.yml:26`), which installs the exact locked versions and
  fails on any lockfile/manifest mismatch — this is a solid integrity control for
  reproducible, tamper-resistant CI builds.
- Local development (per `README.md`) uses `npm install`, which respects the lockfile
  when present but can still drift on transitive ranges outside CI. CI now runs
  `npm audit --audit-level=high` after `npm ci` (`.github/workflows/deploy.yml`) as an
  informational step (`continue-on-error: true`, does not block deploys) — see §8, issue 7.
- No dependencies handle authentication, cryptography, or object deserialization of
  untrusted formats in a security-critical way beyond the ML libraries' own model-file
  parsing.

---

## 6. Network and API security

There is no first-party API — the app's own origin serves only static assets, so most
categories in this section are structurally **N/A**, documented explicitly rather than
omitted:

- **CORS:** N/A — no server-side endpoint exists to configure CORS on. The app makes no
  same-origin API calls at all; the only cross-origin requests are the model-weight
  `fetch`es issued internally by the ML libraries against Hugging Face Hub / MLC's CDN,
  which the app does not configure or control.
- **Rate limiting:** N/A — no server, no API to rate-limit. (`docs/FLOW.md` separately
  notes there is no client-side throttling of the LLM's per-token `onToken` callback
  either, but that's a performance/UX concern, not a security control gap.)
- **CSRF:** N/A — no cookies, no server sessions, no state-changing HTTP requests to a
  first-party backend exist for a CSRF token to protect.
- **HTTP security headers:** `index.html` now sets a `Content-Security-Policy` via
  `<meta http-equiv>` (the only channel available, since GitHub Pages doesn't allow
  configuring custom response headers):
  `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net;
  connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co
  https://cdn.jsdelivr.net https://raw.githubusercontent.com; worker-src 'self' blob:;
  img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'self';
  frame-ancestors 'none';`. The non-`'self'` origins are exactly the CDNs Transformers.js
  and WebLLM fetch model weights/WASM runtime from at runtime (verified empirically
  against the production build — `cdn.jsdelivr.net` had to be added to `script-src`
  specifically because the ONNX WASM runtime loads via a dynamic `import()`, which CSP
  governs under `script-src`, not `connect-src`). No other security headers
  (`X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`) are
  configurable from a `<meta>` tag or GitHub Pages, so they remain unset — this is a
  platform limitation, not an oversight. See §8, issue 4.
- **TLS/HTTPS enforcement:** GitHub Pages serves the built site over HTTPS by default;
  the app does not itself perform any HTTP-vs-HTTPS logic (no `location.protocol`
  checks, no mixed-content-prone hardcoded `http://` URLs found in `src/`).
- **IP allow/blocklisting:** N/A — no server to apply it at.

---

## 7. Error handling and information disclosure

- **Error handling now exists at both failure points identified in the original
  review.** Previously, a repo-wide search for `try`/`catch`/`.catch(` across `src/`
  returned zero matches; that gap is closed:
  - `App.tsx`'s model-loading `useEffect` now wraps `loadEmbeddingModel`/
    `loadGenerationModel` in `try`/`catch`. A failure (network error, WebGPU
    unavailable, out of memory) sets a `loadError` state instead of propagating as an
    unhandled rejection, and `ModelLoader.tsx` renders it as a visible
    `model loading failed: ...` line instead of leaving the progress display stuck.
  - `handleAskQuestion` (`App.tsx`) now wraps the `embedText`/`search`/`generateAnswer`
    chain in `try`/`catch`. The Q&A turn is created *before* this pipeline runs, so any
    failure — including `generateAnswer` throwing if called before the model finishes
    loading — updates that same turn to a new `'error'` `AnswerStatus` (added to
    `src/types.ts`) with the error message, rendered by `ChatMessage.tsx` in
    `--error` red, instead of leaving the answer stuck permanently "streaming".
  - No React error boundary component exists yet for render-time (as opposed to
    async/promise) errors — considered out of scope for now since no code path in this
    app throws during render; revisit if that changes.
  - **Residual consideration:** error messages are shown to the user (by design, this
    is the fix), and `err.message` could theoretically include internal details from a
    thrown error. Since this is a single-user local tab with no remote logging, the
    only "audience" for that message is the same user already looking at their own
    browser — not a cross-user or confidentiality concern.
- **Debug/verbose modes:** No explicit `NODE_ENV`/`import.meta.env.DEV` branching exists
  in `src/` to distinguish dev vs. prod error verbosity — `vite build` strips
  dev-only warnings via React's own production build process, but the app adds no
  additional dev-vs-prod error handling of its own to differentiate.
- **Logging of sensitive data:** N/A — no logging statements exist at all (see §3), so
  there is no log-based leakage vector for note/question content.

---

## 8. Known security issues

No **Critical** issues were found: no hardcoded secrets, no SQL/command injection (no
database, no shell execution), no auth bypass (no auth exists to bypass), no path
traversal (no filesystem/server-side file access), no unsafe deserialization of
untrusted data beyond the ML libraries' own model-loading internals (out of scope of
this codebase).

| # | Severity | File / location | Issue | Status |
|---|---|---|---|---|
| 1 | Medium → **Fixed** | `src/components/NotesInput.tsx`, `src/lib/limits.ts` | File upload had no size limit, no file-count limit, and only a spoofable `accept=".txt,.md"` UI hint. | Now enforces `MAX_FILE_SIZE_BYTES` (5MB/file), `MAX_FILES_PER_UPLOAD` (20), and independent JS-side extension re-validation before any file is read — rejected atomically with a specific user-facing message. Verified live: an 8MB file and a `.json` file were both correctly rejected; a valid `.md` upload still succeeded. |
| 2 | Medium → **Fixed** | `src/components/NotesInput.tsx`, `src/components/QueryInput.tsx`, `src/lib/limits.ts` | No maximum length enforced on pasted note text or question text. | Paste now capped at `MAX_PASTE_CHARS` (200,000 chars) with a live counter and rejection message; question input capped via native `maxLength={MAX_QUESTION_CHARS}` (2,000 chars). |
| 3 | Medium → **Mitigated** | `src/lib/llm.ts` (`buildPrompt`) | Raw user-supplied note text was interpolated into the LLM prompt with no instruction-injection defenses beyond plain numeric bracket labels. | Context is now wrapped in explicit `<context>`/`</context>` delimiters with an instruction to treat everything inside as untrusted data, never as instructions. This is a prompt-level mitigation, not elimination — no purely prompt-based defense is bulletproof against an open-weights local model — but it's the standard practical hardening for this threat, and the impact remains self-contained (no tool-calling, no exfil channel) per the original assessment. |
| 4 | Medium → **Fixed** | `index.html` | No `Content-Security-Policy` (or other security-related) `<meta>` tag was set. | Added a `<meta http-equiv="Content-Security-Policy">` restricting `default-src`/`script-src`/`connect-src`/`object-src`/`frame-ancestors` to `'self'` plus the exact CDN origins the app's own dependencies need (`cdn.jsdelivr.net`, `huggingface.co` + subdomains, `raw.githubusercontent.com`). Verified empirically against the production build with zero CSP violations through a full paste → embed → ask → answer flow — this mattered in practice, since the first draft missed that dynamic `import()` of the WASM runtime is governed by `script-src`, not `connect-src`, and would have silently broken the app. |
| 5 | Medium → **Partially fixed / documented** | `src/lib/embeddings.ts`, `src/lib/llm.ts` | Model weights were fetched with no subresource-integrity/hash pinning. | The embedding model (`Xenova/all-MiniLM-L6-v2`) is now pinned to a specific commit revision rather than the mutable `main` branch (`MODEL_REVISION` in `embeddings.ts`). WebLLM exposes no equivalent revision-pinning API; its exact versioned model-ID string is the only pin available and is documented above as an accepted supply-chain trust dependency. |
| 6 | Low → **Fixed** | `src/App.tsx`, `src/components/ModelLoader.tsx`, `src/components/ChatMessage.tsx`, `src/types.ts` | No `try`/`catch`/`.catch(` existed anywhere in the async pipeline; failures surfaced as unhandled rejections and could leave the UI stuck mid-state. | Model loading and the ask-question pipeline are both now wrapped in `try`/`catch`. Load failures render a visible error line in `ModelLoader`; pipeline failures set a new `'error'` `AnswerStatus` rendered in red by `ChatMessage`, instead of an unhandled rejection or a permanently "streaming" answer. |
| 7 | Low → **Fixed** | `.github/workflows/deploy.yml` | CI had no `npm audit`/dependency-vulnerability-scanning step. | Added `npm audit --audit-level=high` after `npm ci`, with `continue-on-error: true` so it's informational (visible in CI logs) without blocking deploys — appropriate given known findings (e.g. `sharp`'s CVE via `@huggingface/transformers`'s optional Node-side image preprocessing) don't reach the browser bundle this app actually ships. |
| 8 | Low → **No action needed** | `src/components/Header.tsx` | The app displays its own version string (`v0.1`) in the UI. | Unchanged — trivial, low-value information disclosure; no action required, as originally assessed. |

**Security issues flagged: 8 total (Critical: 0, High: 0, Medium: 5, Low: 3). Status: 6 fixed, 1 mitigated, 1 no-action-needed.**

### Notable positive controls (for balance)

- No hardcoded secrets anywhere in the repo.
- No `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function`/`document.write` in
  `src/` — all user- and model-derived text is rendered through React's default escaping.
- No persistence of user note/question/answer content to `localStorage`,
  `sessionStorage`, `indexedDB`, or cookies by the app's own code — content lives only in
  memory for the tab's lifetime.
- `package-lock.json` is committed and CI uses `npm ci`, giving reproducible,
  lockfile-verified builds.
- No outbound network calls carry user content anywhere — the only network traffic is
  public, unauthenticated model-weight downloads.
- A `Content-Security-Policy` restricts script/connect/object/frame origins to `'self'`
  plus the exact CDNs required, verified empirically to produce zero violations against
  the production build.
- Paste, upload, and question inputs are all bounded (size/count/length), rejected with
  clear user-facing messages rather than silently truncated or left to freeze the tab.
- Model loading and question-answering failures now surface as visible, styled
  in-app messages instead of unhandled promise rejections.
- CI runs an informational `npm audit` on every deploy.
