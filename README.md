# Threadline Docs

Threadline Docs is a lightweight collaborative document editor built for the Ajaia assessment. It focuses on the core product loops that matter in a timeboxed internal tool:

- create and rename documents
- rich-text editing in the browser
- a custom right-click shortcut menu inside the editor
- persistence across refreshes
- importing `.txt` and `.md` files into editable drafts
- attaching image files to a document
- a lightweight one-column / two-column document layout toggle
- sharing documents between seeded users
- clearly separating owned vs shared documents

## What’s included

- React + TypeScript frontend with a TipTap editor
- Node HTTP API with file-based persistence
- Seeded demo users and starter documents
- Autosave for document title and body
- One automated test covering persistence and sharing behavior
- Architecture note in [ARCHITECTURE.md](./ARCHITECTURE.md)

## Demo users

Use the user switcher in the top bar to move between seeded users:

- `alice@ajaia.local`
- `bob@ajaia.local`
- `casey@ajaia.local`

The initial seed data includes:

- an Alice-owned document shared with Bob
- a Bob-owned document

That makes the owned/shared distinction visible immediately during review.

## Supported file imports

The app supports:

- `.txt`
- `.md`

Import behavior:

- `.txt` files are converted into paragraphs and line breaks
- `.md` files preserve basic headings, bullets, numbered lists, bold, italic, and inline code

Files over `300 KB` are rejected in the UI for this demo.

## Supported attachments

The app also supports document-associated image attachments:

- `.png`
- `.jpg` / `.jpeg`
- `.gif`
- `.webp`

Attachment behavior:

- attachments belong to a specific document
- the attachment section title can be renamed per document
- each attachment can be renamed or deleted
- thumbnails render inside the document workspace
- uploader name and upload time are preserved
- each attachment can be cited into the document body as a visual reference
- attachments remain visible after refresh and user switching

Image attachments are limited to `1.5 MB` each in this demo because they are stored in the local JSON data file.

## Editor shortcuts and layout

Inside the document page, reviewers can:

- right-click to open a quick action menu
- apply `Bold`, `Italic`, `Underline`
- switch to `Heading 1` / `Heading 2`
- create bullets, numbered lists, quotes, and dividers
- attach an image directly from the context menu
- switch between `1 column` and `2 columns`

The two-column mode is a lightweight persisted layout option intended to make the editor feel a bit closer to a document tool without introducing a much heavier schema.

## Local persistence

Document, sharing, and attachment data are stored in:

`server/data/app-state.json`

That file is created on first run and ignored by git.

## Run locally

Recommended Node version:

- `22.12+`

This environment built successfully on Node `21.7.1`, but Vite prints a version warning. For a clean local/deployed run, use Node 22.

Install dependencies:

```bash
npm install
```

Run the full app in development:

```bash
npm run dev
```

That starts:

- Vite frontend on `http://localhost:5173`
- API server on `http://localhost:8787`

The frontend proxies `/api` requests to the local server automatically.

Build for production:

```bash
npm run build
```

Serve the production build:

```bash
npm run start
```

## Verification

Run the automated test:

```bash
npm run test
```

Run linting:

```bash
npm run lint
```

## Deployment

A starter [render.yaml](./render.yaml) file is included for a simple Node deployment where the same server hosts the built frontend and API.

I did not publish a live URL from this sandboxed environment, but the repo is set up so it can be deployed directly on Render or a similar Node host with:

- build command: `npm install && npm run build`
- start command: `npm run start`

### Frontend on Vercel

If you want to deploy only the frontend to Vercel first:

- set the Vercel project root directory to `gdocs-replica`
- framework preset: `Vite`
- build command: `npm run build`
- output directory: `dist`

The frontend now supports an optional environment variable:

- `VITE_API_BASE_URL`

Examples:

- local backend: `http://localhost:8787`
- deployed backend later: `https://your-backend.example.com`

If `VITE_API_BASE_URL` is not set, the app falls back to same-origin `/api` requests, which only works when the frontend and backend are hosted together.

## Product notes

- Sharing is intentionally lightweight: seeded users plus owner-granted editor access.
- Attachments are intentionally lightweight too: image-only uploads with local persistence and thumbnails.
- Rich-text content is persisted as sanitized HTML, which keeps formatting intact without introducing a heavier document model for this exercise.
- The two-column layout is persisted as document metadata rather than encoded into the rich-text body.
- This is not real-time multiplayer editing; it is a collaboration-ready single-writer flow with shared access and persistent drafts.
