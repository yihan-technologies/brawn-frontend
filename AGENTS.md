# AGENTS.md

`brawn-frontend` is the React/TypeScript client for the Brawn Comunitis package.
The sibling contract repo is `../comunitis-package-brawn`.

## Read first

- `README.md` — architecture, what works, what is intentionally not claimed.
- `packages/core/README.md` — headless core and store interface.
- `design-system/brawn/MASTER.md` and `pages/app-shell.md` — visual rules.
- `../comunitis-package-brawn/FEATURES.md` — honest parity checklist.

## Rules that are easy to get wrong

- **Data lives in threads and links.** Do not add a parallel message/channel
  database in the client. Snapshots contain Threads objects and Brawn typed
  links only.
- **Notifications are a rebuildable projection.** Do not add sender-side
  notification writes or copy summary text/time into notification bodies.
  `deriveDesiredNotifications` is pure; inbox materialization is idempotent.
  Notification bodies carry optional `subjectId` and `hidden` fallbacks (0.1.3):
  stale entries are hidden, not deleted, and selectors skip hidden threads.
- **Live transport lives in `@brawn/live`, not core.** Follow its loader rules:
  never-deleted links from source, deletable links from target (`dir=to`),
  mentions synthesized from message text + member handles, notification subject
  from body fallback. Graph instructions must fit on one line and `return` on
  its own line. Do not switch these back without rerunning the live integration
  suite; they exist because of current graph-query cache behaviour.
- **Do not use Threads `connected` (`3001`) for Brawn relationships.** Use the
  typed link IDs `5000–5007`; `connected` is unique per ordered pair.
- **Deletion is a tombstone.** Never remove a message node with replies. Remove
  only likes/mentions on delete; projection cleans notifications.
- **No timestamps in bodies.** Use thread/link `createdAt`; notification threads
  take `eventAt` from the triggering mention/reply.
- **IDs are strings/bigints, never JS numbers.**
- **The web app writes only through `BrawnStore` commands.** Do not call
  `DemoBrawnStore`-only methods from components except the explicit demo reset
  fallback.
- **Keep fixtures in sync:** edit `../comunitis-package-brawn/testdata/*.json`,
  then run `npm run sync-contract`.
- **Don't claim live Comunitis or privacy features** until implemented and
  tested. The current app runs on `DemoBrawnStore`; private channels/DMs/files
  are unticked in `FEATURES.md`.
- **Accessibility and responsive checks are part of done:** labels, visible
  focus, Escape/focus return in dialogs, no hover-only actions, reduced motion.

## Commands

```bash
npm install
npm run dev
npm test
npm run typecheck
npm run build
npm run sync-contract
```

`@brawn/live` integration tests build and spawn a local Comunitis testserver
when `../comunitis-root/comunitis` exists; otherwise they skip. They install
packages from the GitHub release tags pinned in
`packages/live/src/constants.ts` — bump those together with the backend package.
Live keys must never be written to localStorage; the recovery bundle is the only
explicit export.

UI copy uses “preview” wherever the local store is not a live backend.
