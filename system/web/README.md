# TaPS web client

The browser client: tasks, daily plan, insights, reminders, settings, account and the administrator pages. Next.js 16 and
React 19, styled with Tailwind CSS 4.

## Setup

```bash
pnpm install
pnpm dev        # http://localhost:3000, needs the backend on port 4000
```

`NEXT_PUBLIC_API_URL` is the address of the backend, `http://localhost:4000` by default. It is built into the pages, so
set it before `pnpm build`. Leave it empty when the backend is served from the same address, as in the production stack.

## Structure

- `src/app/` pages. `src/components/` the interface.
- `src/lib/api.ts` requests, session renewal and errors. Every call to the backend goes through `api()`, or
  `apiBlob()` for files.
- `src/lib/local/` the local copy in IndexedDB, the queue of unsent changes, and the synchronization itself.
- `public/sw.js` keeps the pages available offline in production builds.

## Checks

`pnpm typecheck && pnpm lint && pnpm test && pnpm build`

The API and the synchronization protocol are described in [the main README](../README.md).
