# Brawn frontend

A React + TypeScript web client for **Brawn**, the thread-native team workspace
built on [Comunitis](https://github.com/yihan-technologies) packages.

This repository is a small monorepo:

```text
packages/core/   @brawn/core — headless, framework-free client core
apps/web/        @brawn/web  — React + Vite application
design-system/   ui-ux-pro-max output and app-specific overrides
scripts/         contract fixture sync
```

The backend package lives in the sibling repository
[`comunitis-package-brawn`](../comunitis-package-brawn/README.md).

## Quick start

Requirements: Node 20+ (developed on Node 25) and npm 10+.

```bash
npm install
npm run dev
```

Open the URL Vite prints (default <http://localhost:5173>). No server, account
or key is required: the app starts on a seeded, local-first reference workspace
that persists to `localStorage` and syncs between tabs with `BroadcastChannel`.

```bash
npm test            # core + live + web (live integration starts a local testserver when the sibling repo exists)
npm run typecheck   # all workspaces
npm run build       # core -> live -> web production bundle
npm run sync-contract  # refresh core fixtures from ../comunitis-package-brawn/testdata
```

## Connecting a live Comuniti

The app always boots into the local-first preview workspace. Open **Connect live
Comunitis** from the Home backend card (or the broadcast icon in the workspace
rail) and choose one of two modes:

- **Create workspace** — paste the client block of a Comunitis network
  credential JSON, choose a workspace name and admin username, and Brawn
  generates a founder key, calls `createComuniti`, installs pinned Threads +
  Brawn packages, bootstraps the org and opens the live workspace. The target
  server must allow the key to create Comunitis (dev/testserver or an operator
  key).
- **Connect existing** — paste the network credentials JSON, the Comuniti ID
  that contains the Brawn workspace, and a registered signing key (32-byte seed
  or 64-byte seed+public, base64 or hex). Brawn ensures packages are installed
  when the key can manage packages, finds or bootstraps the org root, maps the
  account to its member thread and opens the workspace.

Live keys stay in memory for the tab session. The connection dialog can copy or
download a recovery bundle containing the private key; treat it like a
password. Reloading the page returns to the local preview until you reconnect.
Self-serve account creation, invite redemption and key recovery are not built.

Useful routes (hash-based so every view and thread is linkable):

- `#/home` — workspace overview and catch-up
- `#/channel/t_c_design` — channel timeline
- `#/channel/t_c_design?thread=t_m_d1` — open a thread pane
- `#/activity` — notification inbox
- `#/threads` — threads you take part in
- `#/later` — honest placeholder for saved items
- `#/invite` — preview invite dialog

## What works in this build

- Thread-native workspace home, public channels, channel preview/join/leave,
  create channel, channel details, moderator editing and notification levels.
- Channel timeline with Markdown rendering, safe links, mentions with member
  autocomplete, emoji picker, formatting toolbar, likes, reply-in-thread,
  nested replies, edit and tombstone delete (replies survive).
- Recursive thread pane with per-message reply targeting and message URL focus.
- Activity inbox derived from a rebuildable notification projection: mention
  and reply notifications, all/unread filters, read toggles, mark-all-read.
- Threads view, member profiles, profile editing, presence-free custom status.
- Command palette (`⌘K` / `Ctrl+K`) over channels, people and messages with
  keyboard navigation and jump-to-message highlight.
- Accessible modals, focus trap/return, reduced-motion support, light/dark
  themes, responsive drawer + bottom-nav + full-screen thread layouts.
- Cross-tab demo sync and local persistence.
- Live Comunitis mode through the Connection dialog: create a Comuniti or join
  an existing one, install/update packages, bootstrap or join the org, write
  through the SDK, materialize notifications, and follow committed changes with
  subscriptions plus a polling fallback.
- Live connection panel with Comuniti/root/account details, copy/download
  recovery bundle, and disconnect back to the local preview.

## What is intentionally not claimed yet

- **Self-serve identity onboarding, invites and recovery UX.** Connecting needs
  a registered signing key or a server that allows workspace creation. The
  recovery bundle is manual; key-manager/device-pairing flows are not wired.
- **Private channels and DMs.** Every channel is public to workspace members.
  This is surfaced in the UI and enforced by not offering private controls.
- Files, workspace-wide search, huddles and other Slack parity items. See
  `../comunitis-package-brawn/FEATURES.md` for the complete checklist.

## Architecture

### `@brawn/core`

Framework-free and safe to reuse from a future mobile or desktop shell.

- `constants.ts`, `contract.ts` — the wire contract and validators for all seven
  Brawn content types, plus mention extraction and link field validation.
- `models.ts` — `ThreadId`, thread/link records, workspace snapshot types.
- `notifications.ts` — pure, rebuildable notification projection.
- `selectors.ts` — member/channel views, recursive message trees, unread counts,
  notification feed and thread summaries.
- `store.ts` — `BrawnStore` command surface and `DemoBrawnStore` reference
  implementation (channels, messages, edits, tombstones, likes, mentions,
  notifications, read markers, profile updates, external snapshots, reset).
- `seed.ts` — deterministic seeded workspace for the demo store.

`@brawn/core` has its own build and is publishable independently of the React
app (`packages/core/README.md`). It does not assume React, the DOM, or any
particular future mobile/desktop runtime.

### `@brawn/live`

Live Comunitis transport, built on `comunitis-client` and separate from the
headless core so the local store stays SDK-free.

- `keys.ts`, `credentials.ts` — Ed25519 key generation/parsing, PSK parsing and
  network-credential JSON parsing.
- `codec.ts`, `queries.ts` — Threads object/link encoders and decoders, the
  workspace graph loader and link traversal plan.
- `install.ts` — `createLiveWorkspace`, `connectLiveWorkspace`,
  `ensureBrawnPackages`, `bootstrapBrawnWorkspace`, `disconnectLiveConnection`,
  recovery-bundle export and actionable error messages.
- `store.ts` — `ComunitisBrawnStore implements BrawnStore`: graph reads, object
  and link writes, notification projection, subscription/polling refresh.
- Integration tests spawn a local Comunitis `testserver`, create a Comuniti,
  install packages from the pinned release tags, bootstrap, write/read/edit/
  delete/like, test notifications/read state and sync a second live client.

### `@brawn/web`

- `src/lib/store.tsx` — `BrawnProvider` managing the local preview store
  (`DemoBrawnStore` + localStorage + BroadcastChannel) and the optional live
  `@brawn/live` connection, with `useBrawnSnapshot` via `useSyncExternalStore`.
- `src/components/ConnectionModal.tsx` — connect/create UI, live details,
  recovery bundle and disconnect.
- `src/lib/router.ts` — tiny history-based hash router.
- `src/components/` — views and UI primitives. The web app never talks to a
  storage backend directly; writes go through `BrawnStore` commands.
- `src/styles/` — semantic tokens + app styles generated from the design system.
- `design-system/brawn/pages/app-shell.md` — app-specific override of the local
  `ui-ux-pro-max` master (palette refinement, density, motion, responsive rules).

### Design system

The local `ui-ux-pro-max` skill was run with
`"team chat workplace collaboration messaging productivity"` and persisted to
`design-system/brawn/MASTER.md` (teal focus + orange action, Plus Jakarta Sans,
flat design). The app-shell override adapts the landing-page output to chat:
lower-chroma canvas, AA-safe button colors, restrained shadows, standard
density and explicit light/dark tokens in `apps/web/src/styles/tokens.css`.

### Data model in one minute

Everything is a thread or a link. Brawn threads are Threads package objects
(`3000`) with a `brawn.*.1` content type and JSON body. Hierarchy uses Threads
child links. Relationships use Brawn typed links (`5000–5007`): channel
membership, authorship, likes, mentions, notification subject, notification
read, read marker, inbox owner. The backend README has the full tables.

Notifications are **not** authored by senders. They are materialized from source
messages, mentions, membership and authorship by `notifications.ts`; rebuilding
an inbox produces the same notification set. A notification thread takes the
timestamp of its triggering mention/reply, not the rebuild time.

## Live transport notes

The live store is intentionally conservative about correctness:

- **Link traversal plan.** Graph link rows omit one endpoint's traversal
  parent, and in the current Comunitis server build a deleted link can remain
  visible from the source side while the target side marks it deleted. The
  loader therefore reads never-deleted links from source threads and deletable
  state links (membership, likes, read markers, notification reads) from target
  threads (`dir=to`). It runs sequentially for determinism.
- **Mentions in live state are synthesized** from active message Markdown and
  member handles. Mention links are still written to the server for contract
  compatibility, but state reconstruction does not depend on the graph link
  query surviving unrelated writes on member objects.
- **Notification bodies carry `subjectId` + optional `hidden`** (package
  0.1.3). The live projection uses those fields instead of deleting links on
  notification objects: stale notifications are hidden and can be unhidden if
  the mention returns. Contract links remain for compatibility.
- **Writes await a refresh.** Commands perform signed SDK writes, then reload
  and reconcile the graph; UI handlers await and surface errors. Subscriptions
  debounce a refresh; gaps trigger immediate refresh; failed subscription setup
  falls back to 8-second polling.
- **Keys are memory-only.** No live private key is persisted to localStorage.

Large workspaces will need batched link reads or an indexer; the per-target
loader is appropriate for the current workspace sizes and keeps the contract
honest.

## Testing

- Core: validated body cases (shared with Go), contract alignment, notification
  projection idempotence/rebuild, membership timing, nested replies, tombstones,
  likes, unread counts, profile editing, external snapshot handling.
- Live unit: credential/key/PSK parsing, query shape, error mapping, pinned
  package versions.
- Live integration (requires `../comunitis-root/comunitis`): real testserver,
  Comuniti creation, GitHub package install, bootstrap, messages/likes/edits/
  tombstone delete, mention notification projection + stale hiding, cross-client
  realtime subscription sync, read markers, notification read/unread, profile
  update, package no-op.
- Web: Markdown safety, seeded channel, mention autocomplete + send + thread
  reply, Activity read flow, mark-all-read filter, command palette navigation,
  create-channel, join preview, live connection dialog, theme toggle.
- Backend package: `cd ../comunitis-package-brawn && make test && make check`.
