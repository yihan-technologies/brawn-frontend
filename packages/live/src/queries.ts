import type { ComunitisClient } from 'comunitis-client';
import {
  CONTENT_TYPES,
  asThreadId,
  extractMentions,
  type LinkRecord,
  type ThreadId,
  type ThreadRecord,
} from '@brawn/core';
import {
  LINK_LOAD_PLAN,
  THREAD_OBJECT,
  THREADS_CHILD_LINK,
  type LinkLoadSpec,
} from './constants';
import {
  decodeBrawnThreadRow,
  decodeIncomingLinkRow,
  decodeLinkRow,
  parseGraphResponse,
  protectedBodyBytes,
  type GraphResponseLike,
  type RawLinkRow,
  type RawObjectRow,
} from './codec';
import type { BodyCipher } from './encryption';

export interface WorkspaceQueryContext {
  /** Required when the workspace has configured a protected payload. */
  bodyCipher?: BodyCipher;
  client: ComunitisClient;
  comunitiID: string;
  signKeyId: bigint;
  timeout?: number;
  /** Optional explicit target peer, mainly for single-server tests. */
  targetPeer?: unknown;
}

export interface WorkspaceGraph {
  threads: Record<string, ThreadRecord>;
  links: LinkRecord[];
  orgRoots: ThreadId[];
}

function queryRows(data: unknown, key: string): unknown[] {
  if (!data || typeof data !== 'object') return [];
  const value = (data as Record<string, unknown>)[key];
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  return [value];
}

export async function runGraphQuery(ctx: WorkspaceQueryContext, query: string): Promise<unknown> {
  const options: Record<string, unknown> = {
    comunitiID: ctx.comunitiID,
    fanout: false,
    timeout: ctx.timeout ?? 30_000,
  };
  if (ctx.targetPeer) options.targetPeer = ctx.targetPeer;
  const response = (await ctx.client.graphQuery(
    query,
    ctx.signKeyId,
    0,
    options as never,
  )) as unknown as GraphResponseLike;
  return parseGraphResponse(response);
}

export function linkQuery(threadId: ThreadId, linkTypeId: number, dir: 'from' | 'to' = 'to'): string {
  const id = BigInt(threadId).toString();
  return [
    `graph((type=${THREAD_OBJECT} id=${id} save=src), (link=${linkTypeId} dir=${dir} to=${THREAD_OBJECT} save=links), (type=${THREAD_OBJECT} save=targets))`,
    'return(map, links, targets)',
  ].join('\n');
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

interface LinkTask {
  /** The queried thread: source for dir=from, target for dir=to. */
  threadId: ThreadId;
  linkTypeId: number;
  dir: 'from' | 'to';
  threadCreatedAt: string;
}

/**
 * Load every Brawn thread and link. Threads come from one type-3000 query.
 * Links are fetched per target thread with `dir=to` because graph link rows
 * omit the target endpoint's traversal parent; reading from the target side
 * also avoids the current FROM-side stale cache after link deletion. Queries
 * are bounded and run with concurrency 8.
 */
async function decodeThreadRow(row: RawObjectRow, ctx: WorkspaceQueryContext): Promise<ThreadRecord | null> {
  const ciphertext = protectedBodyBytes(row);
  if (!ciphertext) return decodeBrawnThreadRow(row);
  if (!ctx.bodyCipher) {
    throw new Error('This workspace stores encrypted Brawn payloads. Connect with a key-manager grant for level 1.');
  }
  let plain: Uint8Array;
  try {
    plain = await ctx.bodyCipher.decrypt(ciphertext);
  } catch (error) {
    throw new Error(`Could not decrypt a Brawn thread: ${error instanceof Error ? error.message : String(error)}`);
  }
  return decodeBrawnThreadRow(row, plain);
}

export async function loadWorkspaceGraph(ctx: WorkspaceQueryContext): Promise<WorkspaceGraph> {
  const threadData = await runGraphQuery(
    ctx,
    `objects((type=${THREAD_OBJECT} save=threads limit=10000))\nreturn(map, threads)`,
  );
  const threads: Record<string, ThreadRecord> = {};
  for (const raw of queryRows(threadData, 'threads')) {
    const row = raw as RawObjectRow;
    const thread = await decodeThreadRow(row, ctx);
    if (thread) threads[thread.id] = thread;
  }

  const tasks: LinkTask[] = [];
  for (const thread of Object.values(threads)) {
    for (const spec of LINK_LOAD_PLAN[thread.contentType] ?? []) {
      tasks.push({
        threadId: thread.id,
        linkTypeId: spec.linkTypeId,
        dir: spec.dir,
        threadCreatedAt: thread.createdAt,
      });
    }
  }

  // Run sequentially: concurrent graph traversals on the same server can race
  // link caches, so correctness wins over a parallel fan-out here.
  const results = await mapLimit(tasks, 1, async (task) => {
    const data = await runGraphQuery(ctx, linkQuery(task.threadId, task.linkTypeId, task.dir));
    return {
      task,
      rows: queryRows(data, 'links') as RawLinkRow[],
      targets: queryRows(data, 'targets') as RawObjectRow[],
    };
  });

  const links: LinkRecord[] = [];
  for (const { task, rows, targets } of results) {
    if (task.linkTypeId === THREADS_CHILD_LINK) {
      for (const row of rows) {
        if (row.Deleted || row.HardDeleted) continue;
        const otherId = BigInt(row.ToID).toString();
        if (task.dir === 'to') {
          // Queried from the child: the link's other endpoint is its parent.
          if (threads[otherId] && !threads[task.threadId]!.parentId) {
            threads[task.threadId]!.parentId = asThreadId(otherId);
          }
        } else {
          // Queried from the parent: the link's other endpoint is its child.
          const child = threads[otherId];
          if (child && !child.parentId) child.parentId = task.threadId;
        }
      }
      continue;
    }
    const otherCreatedAt = new Map<string, string>();
    for (const raw of targets) {
      const other = await decodeThreadRow(raw, ctx);
      if (other) otherCreatedAt.set(other.id, other.createdAt);
    }
    for (const row of rows) {
      const otherId = BigInt(row.ToID).toString();
      let link: LinkRecord | null;
      if (task.dir === 'from') {
        // Non-deletable links read from their source side (author, inbox owner).
        link = decodeLinkRow(task.linkTypeId, task.threadId, row, task.threadCreatedAt);
      } else {
        const at = otherCreatedAt.get(otherId) ?? task.threadCreatedAt;
        link = decodeIncomingLinkRow(task.linkTypeId, task.threadId, row, at);
      }
      if (!link) continue;
      if (!threads[link.from] || !threads[link.to]) continue;
      links.push(link);
    }
  }

  synthesizeMentionLinks(threads, links);
  links.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  fixOrphanParents(threads);

  const orgRoots = Object.values(threads)
    .filter((thread) => thread.contentType === CONTENT_TYPES.org && !thread.parentId)
    .map((thread) => thread.id)
    .sort();

  return { threads, links, orgRoots };
}

function synthesizeMentionLinks(threads: Record<string, ThreadRecord>, links: LinkRecord[]): void {
  // Remove any stale/preloaded mention edges; message text is authoritative for
  // the current mention set. The live store still writes mention links for
  // contract compatibility, but state reconstruction does not depend on the
  // graph link query surviving unrelated writes on member objects.
  for (let i = links.length - 1; i >= 0; i -= 1) {
    if (links[i]!.relation === 'mention') links.splice(i, 1);
  }
  const memberByHandle = new Map<string, ThreadId>();
  for (const thread of Object.values(threads)) {
    if (thread.contentType === CONTENT_TYPES.member) memberByHandle.set(thread.body.handle, thread.id);
  }
  const seen = new Set<string>();
  for (const thread of Object.values(threads)) {
    if (thread.contentType !== CONTENT_TYPES.message || thread.body.state !== 'active') continue;
    for (const handle of extractMentions(thread.body.text)) {
      const memberId = memberByHandle.get(handle);
      if (!memberId) continue;
      const id = `mention:${thread.id}:${memberId}`;
      if (seen.has(id)) continue;
      seen.add(id);
      links.push({
        id,
        relation: 'mention',
        from: thread.id,
        to: memberId,
        createdAt: thread.updatedAt ?? thread.createdAt,
      });
    }
  }
}

function fixOrphanParents(threads: Record<string, ThreadRecord>): void {
  for (const thread of Object.values(threads)) {
    if (thread.parentId && !threads[thread.parentId]) delete thread.parentId;
  }
}

export function findOrgRoot(graph: WorkspaceGraph, requestedRootId?: ThreadId): ThreadId {
  if (requestedRootId) {
    const requested = graph.threads[requestedRootId];
    if (!requested || requested.contentType !== CONTENT_TYPES.org) {
      throw new Error(`Root thread ${requestedRootId} is not a Brawn org thread in this Comuniti.`);
    }
    return requestedRootId;
  }
  if (graph.orgRoots.length === 0) {
    throw new Error('This Comuniti has no Brawn workspace root yet.');
  }
  if (graph.orgRoots.length > 1) {
    throw new Error(
      `This Comuniti contains ${graph.orgRoots.length} Brawn org roots. Supply the root thread ID to choose one.`,
    );
  }
  return graph.orgRoots[0]!;
}

/** Find the member thread bound to a Comuniti account ID. */
export function findMemberIdForAccount(
  threads: Record<string, ThreadRecord>,
  accountId: string,
): ThreadId | undefined {
  const matches = Object.values(threads)
    .filter(
      (thread) =>
        thread.contentType === CONTENT_TYPES.member && thread.body.accountId === accountId,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return matches[0]?.id;
}

export function directoryId(
  threads: Record<string, ThreadRecord>,
  kind: 'channels' | 'members' | 'notifications',
): ThreadId | undefined {
  return Object.values(threads).find(
    (thread) =>
      thread.contentType === CONTENT_TYPES.directory && thread.body.kind === kind,
  )?.id;
}

export interface SimpleThreadRow {
  id: ThreadId;
  contentType: string;
  body: unknown;
  createdAt: string;
}

/** Read only thread rows, used before link types are known to exist. */
export async function loadThreadRows(ctx: WorkspaceQueryContext): Promise<SimpleThreadRow[]> {
  const data = await runGraphQuery(
    ctx,
    `objects((type=${THREAD_OBJECT} save=threads limit=10000))\nreturn(map, threads)`,
  );
  const out: SimpleThreadRow[] = [];
  for (const raw of queryRows(data, 'threads')) {
    const thread = await decodeThreadRow(raw as RawObjectRow, ctx);
    if (thread) out.push({ id: thread.id, contentType: thread.contentType, body: thread.body, createdAt: thread.createdAt });
  }
  return out;
}
