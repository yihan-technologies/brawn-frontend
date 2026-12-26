# @brawn/live

Live Comunitis transport for Brawn. It implements `BrawnStore` from
`@brawn/core` on top of the `comunitis-client` SDK.

```ts
import { createLiveWorkspace, parseNetworkCredential } from '@brawn/live';

const network = parseNetworkCredential(networkCredentialJson);
const connection = await createLiveWorkspace({
  network,
  orgName: 'Brawn Studio',
  username: 'admin',
  adminName: 'Ada Lovelace',
  adminHandle: 'ada',
});
console.log(connection.store.getState());
// later
await disconnectLiveConnection(connection);
```

Or join an existing workspace:

```ts
import { connectLiveWorkspace } from '@brawn/live';

const connection = await connectLiveWorkspace({
  network,
  privateKey, // registered 32-byte seed or 64-byte key, base64/hex
  comunitiID,
  // rootId: optional when the Comuniti has exactly one Brawn org root
});
```

## What it does

- **Packages:** `ensureBrawnPackages` reads `packageStatus`, then fetches and
  applies pinned `io.comunitis.threads` and `io.comunitis.brawn` releases with
  maintainer keys pinned. Current Brawn target: `0.1.3`.
- **Bootstrap:** `bootstrapBrawnWorkspace` creates the org root, directories,
  founder member, notification inbox, `#general` and the linking graph using
  the caller's signing key.
- **Member mapping:** the Comuniti account ID from `accountInfo` maps to the
  `brawn.member.1` thread with the same `accountId`. If no profile exists and
  the key can write, one is created under `members` with its inbox and owner
  link.
- **Reads:** `loadWorkspaceGraph` loads type-3000 objects once, then follows a
  per-content-type link traversal plan. Link queries are single-line graph
  instructions; a `return` must be on its own line.

## Link traversal and projection notes

These exist because of the current graph-query protocol/server cache behaviour:

1. **Never-deleted links from the source; deletable links from the target.**
   Child links (parent lookup from the child), membership, likes, read markers
   and notification reads are read with `dir=to`. Authorship and inbox ownership
   are read with `dir=from`. A soft/hard deleted link can still appear from its
   FROM side; the TO-side row carries `Deleted: true`.
2. **Mentions are synthesized in state** from active message Markdown and member
   handles. Mention links are still written to the server, but the loader does
   not depend on the mention link query after unrelated writes on member
   threads. Editing a message updates its text, so the mention set updates on
   the next refresh.
3. **Notifications use body fallbacks.** The projection stores `subjectId` in
   the notification body and marks stale entries with `hidden: true` (package
   `0.1.3`) instead of deleting links on notification objects. Existing
   notifications are reused by `(recipient, subject, kind)`; a hidden entry is
   unhidden if the mention/reply returns.
4. **Refreshes are serialized.** Commands write through the SDK, then await a
   refresh that reloads the graph and reconciles notifications. Live updates
   arrive through `subscribeUpdates` with a 180ms debounce and gap-triggered
   refresh. If the subscription cannot open, an 8s polling fallback starts.

## Security and recovery

- Private keys live in memory. The web client never writes them to localStorage.
- `exportLiveConnectionBundle(connection)` returns a JSON bundle containing the
  private key plus network + Comuniti IDs. The UI warns before copying or
  downloading it.
- `connectLiveWorkspace` requires an account registered in the target Comuniti.
  The founder created by `createLiveWorkspace` has the `super` role. For a
  non-founder member, the Comuniti admin must grant
  `pkg:io.comunitis.brawn:member` before writes succeed.
- Server permission for creating Comunitis is operator/admin-controlled in
  production; the testserver sets `COMUNITIS_ALLOW_ANY_CREATOR=1`.

## Testing

`test/live.integration.test.ts` builds `cmd/testserver` from the sibling
`../comunitis-root/comunitis` repository, starts a fresh node, and exercises
the real SDK end to end:

- create Comuniti + install pinned packages from GitHub + bootstrap;
- send/edit/delete/like messages and nested replies;
- create another member, project mention notifications, hide stale notifications
  after an edit removes the mention;
- connect a second client with the same key and observe realtime sync;
- read/unread notifications, read markers, profile update, package status.

The suite is skipped when the sibling Comuniti server source is absent. Unit
tests for credentials, keys/PSK parsing, query shape, error mapping and release
pins run everywhere.
