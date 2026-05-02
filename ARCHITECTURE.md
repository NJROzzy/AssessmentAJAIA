# Architecture Note

## What I prioritized

I optimized for a strong, end-to-end product loop instead of a perfect Google Docs clone:

- reliable document CRUD
- a coherent rich-text editing experience
- Docs-style quick actions via custom right-click menu
- file import that fits the workflow
- image attachments that stay associated with a document
- a demonstrable sharing model
- persistence reviewers can verify quickly

That tradeoff felt better than spending most of the time polishing editor chrome while leaving sharing or persistence incomplete.

## Stack choices

### Frontend

- React + TypeScript + Vite
- TipTap for rich-text editing

The original prototype already had rich-text/editor exploration, but for the assessment build I switched to TipTap as the editing core because it gives stable formatting behavior for headings, bold, italic, underline, and lists without carrying forward prototype-only selection code.

### Backend

- small Node HTTP server using built-in modules
- no external backend framework

This keeps the project lightweight and easy to review while still showing full-stack ownership: routing, validation, persistence, and access checks are explicit in the codebase.

### Persistence

- JSON file store at `server/data/app-state.json`

For this scope, a file-based store is the fastest way to demonstrate:

- documents surviving refreshes
- reopening saved drafts
- sharing state persisting across users

If this product were moving beyond assessment scope, I would replace the store with SQLite or Postgres and keep the same high-level domain model.

## Data model

The app uses three main record types:

- `users`
- `documents`
- `shares`

Documents store:

- owner
- title
- sanitized HTML content
- layout mode (`standard` or `two-column`)
- timestamps
- optional source file name for imported drafts

Shares store:

- target document
- collaborator user
- permission (`editor`)
- who granted access

Attachments store:

- target document
- image file metadata
- embedded data URL payload
- uploader user
- upload timestamp

## Security and trust model

This is intentionally a lightweight internal-tool demo:

- authentication is simulated with seeded users
- the active user is selected in the UI and passed in request headers
- the server still enforces access checks for document reads, writes, and sharing

Content is persisted as sanitized HTML. The sanitizer is intentionally narrow and pragmatic for this exercise, not a full production-grade HTML security layer.

## Tradeoffs

### Why HTML instead of a custom document model?

Persisting HTML is the fastest way to preserve formatting and reopen rich-text drafts reliably in a timebox. It keeps the full loop simple:

- editor outputs HTML
- backend stores HTML
- reopening a document restores formatting directly

Attachments follow the same spirit: for this scope, image data is stored directly in the local JSON file rather than introducing multipart uploads plus object storage.

The two-column setting is stored separately as document metadata. That keeps the persisted document body simpler while still enabling a Google-Docs-like layout affordance.

### Why seeded users instead of full auth?

The assignment asks for product judgment and working logic. Seeded users make it easy for reviewers to demonstrate ownership and sharing immediately, without burning time on passwords, signup, or session plumbing.

### Why not real-time collaboration?

Real-time presence, conflict resolution, and multiplayer syncing are large problems on their own. For this build, I chose to finish:

- persistent drafts
- a believable share flow
- multi-user access checks

before attempting websockets or CRDT/OT behavior.

### Why treat photo upload as attachments instead of inline editor images?

The requirement allowed product-relevant file handling, not necessarily full media editing inside the document body. An attachment panel is a better timeboxed choice because it:

- clearly satisfies the upload requirement
- keeps the editor model simpler and more reliable
- makes persistence and sharing easier to demonstrate
- feels believable for internal collaborative workflows

### Why a custom context menu?

The visible toolbar is still there, but a custom right-click menu adds a more document-tool feeling and gives reviewers a fast path to common actions without introducing a very large command surface.

## What I would add next

- SQLite or Postgres persistence
- object storage for attachments instead of embedding them in the JSON store
- richer layout primitives beyond the current one-column / two-column document mode
- real auth and invite flow
- share roles (`viewer` vs `editor`)
- delete/archive flows
- collaborative cursors and live presence
- revision history
- stronger HTML sanitization and paste handling
- chunk splitting to reduce the large frontend bundle warning
