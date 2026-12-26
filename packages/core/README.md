# @brawn/core

Headless Brawn client core. No React, no DOM.

```ts
import {
  DemoBrawnStore,
  getChannelMessages,
  getCurrentMember,
  getUnreadNotificationCount,
  seedIds,
} from '@brawn/core';

const store = new DemoBrawnStore();
const rootId = store.sendMessage({
  channelId: seedIds.design,
  text: 'A new idea @maya',
});
const state = store.getState();
getChannelMessages(state, seedIds.design);
getCurrentMember(state);
getUnreadNotificationCount(state);
```

## What is here

| Module | Responsibility |
|---|---|
| `constants` / `contract` | Content types, limits, body validators, codecs, mention extraction, link validation |
| `models` | Snapshot, thread and link records; branded `ThreadId` strings |
| `notifications` | Pure desired-notification derivation and dedupe keys |
| `selectors` | Channel/member views, recursive message trees, read/unread, activity feed, thread summaries |
| `store` | `BrawnStore` command surface + `DemoBrawnStore` local-first implementation |
| `seed` | Deterministic demo workspace |

## `BrawnStore`

Every write a client needs is a command: channel create/update/join/leave and
notification level; send/edit/delete message; like toggle; channel read;
notification read; profile update. `DemoBrawnStore` implements this in memory
with optional `persist` and `broadcast` callbacks and `applyExternalSnapshot`
for another tab/device snapshot.

A future live store implements the same interface over the Comunitis SDK. UI
code should depend on `BrawnStore`, not on `DemoBrawnStore` methods such as
`resetDemo`.

## IDs and time

- IDs are decimal strings in the snapshot (`ThreadId`) and must stay strings —
  Comunitis object IDs are 64-bit and unsafe as JavaScript numbers.
- Thread and link timestamps are ISO strings supplied by the snapshot. Seed and
  demo commands use a monotonic clock so ordering is deterministic.
- Notification threads use the triggering mention/reply time (`eventAt`) even if
  they are materialized later.

## Contract fixtures

`fixtures/contract.json` and `fixtures/body_cases.json` are copies of
`comunitis-package-brawn/testdata/*`. Refresh them with:

```bash
npm run sync-contract   # from the brawn-frontend repository root
```

The Go and TypeScript suites both execute the shared body cases, so a codec
change on one side fails the other side.

## Live transport

`@brawn/live` (`packages/live`) implements the same `BrawnStore` interface over
the Comunitis JS SDK. It recreates the snapshot from the graph, uses the
notification body fallbacks (`subjectId`, `hidden`) and keeps mention edges
synthesized from message text. The shared selectors and components do not
change between demo and live mode. See `packages/live/README.md` for the
traversal rules, security model and integration tests.

## Upgrading the contract

When a new backend package adds body fields or link types, bump the version and
trusted-key constants in `packages/live/src/constants.ts`, update core
validators/selectors, and refresh fixtures with `npm run sync-contract`.

## Upgrade policy

- Unknown optional body fields are ignored on read.
- Unsupported content type majors throw `UnsupportedContentTypeError`; callers
  should show an “update required” state rather than guessing.
- Writes go through `validateBody` / `activeMessage` so invalid or future-shaped
  bodies cannot leave the client.
