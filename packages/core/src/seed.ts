import { CONTENT_TYPES, MESSAGE_FORMAT_MARKDOWN, SCHEMA_VERSION } from './constants';
import {
  asThreadId,
  type BrawnSnapshot,
  type LinkRecord,
  type ThreadId,
  type ThreadRecord,
  type WorkspaceSnapshot,
} from './models';

const ids = {
  org: asThreadId('t_org'),
  dirChannels: asThreadId('t_dir_channels'),
  dirMembers: asThreadId('t_dir_members'),
  dirNotifications: asThreadId('t_dir_notifications'),
  ada: asThreadId('t_m_ada'),
  maya: asThreadId('t_m_maya'),
  jonas: asThreadId('t_m_jonas'),
  priya: asThreadId('t_m_priya'),
  sam: asThreadId('t_m_sam'),
  general: asThreadId('t_c_general'),
  design: asThreadId('t_c_design'),
  engineering: asThreadId('t_c_engineering'),
  launch: asThreadId('t_c_launch'),
  random: asThreadId('t_c_random'),
} as const;

/** Deterministic demo workspace. Created relative to nowMs so the timeline looks alive. */
export function createSeedSnapshot(nowMs = Date.now()): WorkspaceSnapshot {
  const threadMap = new Map<ThreadId, ThreadRecord>();
  const links: LinkRecord[] = [];
  let linkSeq = 0;

  const at = (hoursAgo: number): string => new Date(nowMs - hoursAgo * 3_600_000).toISOString();

  const addThread = (thread: ThreadRecord): ThreadId => {
    threadMap.set(thread.id, thread);
    return thread.id;
  };
  const addLink = (
    relation: LinkRecord['relation'],
    from: ThreadId,
    to: ThreadId,
    createdAt: string,
    fields?: Record<string, string>,
  ): void => {
    linkSeq += 1;
    links.push({
      id: `l_${String(linkSeq).padStart(4, '0')}`,
      relation,
      from,
      to,
      createdAt,
      ...(fields ? { fields } : {}),
    });
  };
  const addChannelMember = (
    memberId: ThreadId,
    channelId: ThreadId,
    role: 'member' | 'moderator',
    notify: 'all' | 'mentions' | 'muted',
    createdAt: string,
  ): void => {
    addLink('channelMember', memberId, channelId, createdAt, {
      role,
      notify,
      joinedAt: createdAt,
    });
  };
  const addMember = (
    id: ThreadId,
    body: Extract<ThreadRecord, { contentType: typeof CONTENT_TYPES.member }>['body'],
    accent: string,
    createdAt: string,
  ): void => {
    addThread({ id, contentType: CONTENT_TYPES.member, parentId: ids.dirMembers, body: { ...body, accent }, createdAt });
  };
  const addChannel = (
    id: ThreadId,
    author: ThreadId,
    name: string,
    topic: string,
    purpose: string,
    createdAt: string,
  ): void => {
    addThread({
      id,
      contentType: CONTENT_TYPES.channel,
      parentId: ids.dirChannels,
      body: { schemaVersion: SCHEMA_VERSION, name, topic, purpose },
      createdAt,
    });
    addLink('contentAuthor', id, author, createdAt);
  };
  const addMessage = (
    id: ThreadId,
    parentId: ThreadId,
    author: ThreadId,
    text: string,
    createdAt: string,
    opts: { broadcast?: boolean; mentions?: ThreadId[] } = {},
  ): void => {
    const body = {
      schemaVersion: SCHEMA_VERSION,
      format: MESSAGE_FORMAT_MARKDOWN,
      text,
      state: 'active' as const,
      ...(opts.broadcast ? { broadcast: true } : {}),
    };
    addThread({ id, contentType: CONTENT_TYPES.message, parentId, body, createdAt });
    addLink('contentAuthor', id, author, createdAt);
    for (const memberId of opts.mentions ?? []) addLink('mention', id, memberId, createdAt);
  };
  const like = (memberId: ThreadId, messageId: ThreadId, atTime: string): void => {
    addLink('like', memberId, messageId, atTime);
  };

  // --- Root and directories -------------------------------------------------
  addThread({
    id: ids.org,
    contentType: CONTENT_TYPES.org,
    body: {
      schemaVersion: SCHEMA_VERSION,
      name: 'Brawn Studio',
      slug: 'brawn-studio',
      description: 'A small product studio building calmer tools for thoughtful teams.',
    },
    createdAt: at(24 * 45),
  });
  for (const [id, kind] of [
    [ids.dirChannels, 'channels'],
    [ids.dirMembers, 'members'],
    [ids.dirNotifications, 'notifications'],
  ] as const) {
    addThread({
      id,
      contentType: CONTENT_TYPES.directory,
      parentId: ids.org,
      body: { schemaVersion: SCHEMA_VERSION, kind },
      createdAt: at(24 * 44),
    });
  }

  // --- Members --------------------------------------------------------------
  addMember(
    ids.ada,
    {
      schemaVersion: SCHEMA_VERSION,
      handle: 'ada',
      displayName: 'Ada Lovelace',
      accountId: '1001',
      title: 'Founding engineer',
      bio: 'Turns constraints into elegant machines. Usually found in the thread pane.',
      pronouns: 'she/her',
      status: { text: 'In the flow', emoji: '🌿' },
    },
    'teal',
    at(24 * 44),
  );
  addMember(
    ids.maya,
    {
      schemaVersion: SCHEMA_VERSION,
      handle: 'maya',
      displayName: 'Maya Chen',
      accountId: '1002',
      title: 'Product designer',
      bio: 'Interface details, systems thinking, and very strong opinions about empty states.',
      pronouns: 'she/her',
      status: { text: 'Sketching flows', emoji: '🎨' },
    },
    'orange',
    at(24 * 44),
  );
  addMember(
    ids.jonas,
    {
      schemaVersion: SCHEMA_VERSION,
      handle: 'jonas',
      displayName: 'Jonas Weber',
      accountId: '1003',
      title: 'Staff engineer',
      bio: 'Distributed systems, crisp APIs, and making the complicated feel obvious.',
      pronouns: 'he/him',
      status: { text: 'Heads down', emoji: '🛠️' },
    },
    'violet',
    at(24 * 44),
  );
  addMember(
    ids.priya,
    {
      schemaVersion: SCHEMA_VERSION,
      handle: 'priya',
      displayName: 'Priya Nair',
      accountId: '1004',
      title: 'Product lead',
      bio: 'Keeps the launch honest and the room curious.',
      pronouns: 'she/her',
      status: { text: 'Back at 2', emoji: '☕' },
    },
    'rose',
    at(24 * 44),
  );
  addMember(
    ids.sam,
    {
      schemaVersion: SCHEMA_VERSION,
      handle: 'sam',
      displayName: 'Sam Rivera',
      accountId: '1005',
      title: 'Platform engineer',
      bio: 'Keeps the pipes flowing so the product can stay simple.',
      pronouns: 'they/them',
      status: { text: 'Shipping', emoji: '🚀' },
    },
    'blue',
    at(24 * 44),
  );

  // One notification inbox per member. Individual notifications are materialized
  // later by the rebuildable projection in notifications.ts.
  for (const memberId of [ids.ada, ids.maya, ids.jonas, ids.priya, ids.sam]) {
    const inboxId = asThreadId(memberId.replace('t_m_', 't_inbox_'));
    addThread({
      id: inboxId,
      contentType: CONTENT_TYPES.inbox,
      parentId: ids.dirNotifications,
      body: { schemaVersion: SCHEMA_VERSION },
      createdAt: at(24 * 44),
    });
    addLink('inboxOwner', memberId, inboxId, at(24 * 44));
  }

  // --- Channels -------------------------------------------------------------
  addChannel(ids.general, ids.priya, 'general', 'Company-wide updates and conversations', 'What everyone needs to know, and where new people say hello.', at(24 * 30));
  addChannel(ids.design, ids.maya, 'design-critique', 'Work in progress, honest feedback, better interfaces', 'Share early. Critique the work, never the person.', at(24 * 29));
  addChannel(ids.engineering, ids.jonas, 'engineering', 'Contracts, code and the occasional incident', 'Decisions, trade-offs and links to things worth reading.', at(24 * 28));
  addChannel(ids.launch, ids.priya, 'launch-room', 'Everything between here and launch day', 'Open questions and decisions for the Thursday review.', at(24 * 27));
  addChannel(ids.random, ids.maya, 'random', 'Small joys, good links, no agenda', 'The water cooler, minus the awkward small talk.', at(24 * 26));

  const join = (memberId: ThreadId, channelId: ThreadId, role: 'member' | 'moderator', notify: 'all' | 'mentions' | 'muted' = 'mentions'): void => {
    // Joined before the channels' history starts, so seed notifications include
    // mentions and replies made while these members were present.
    addChannelMember(memberId, channelId, role, notify, at(24 * 25));
  };
  join(ids.priya, ids.general, 'moderator');
  join(ids.ada, ids.general, 'member');
  join(ids.maya, ids.general, 'member');
  join(ids.jonas, ids.general, 'member');
  join(ids.sam, ids.general, 'member');

  join(ids.maya, ids.design, 'moderator');
  join(ids.ada, ids.design, 'member');
  join(ids.jonas, ids.design, 'member');
  join(ids.priya, ids.design, 'member');
  join(ids.sam, ids.design, 'member');

  join(ids.jonas, ids.engineering, 'moderator');
  join(ids.ada, ids.engineering, 'member');
  join(ids.sam, ids.engineering, 'member');
  join(ids.priya, ids.engineering, 'member');

  join(ids.priya, ids.launch, 'moderator');
  join(ids.ada, ids.launch, 'member');
  join(ids.maya, ids.launch, 'member');
  join(ids.jonas, ids.launch, 'member');

  join(ids.maya, ids.random, 'moderator');
  join(ids.jonas, ids.random, 'member');
  join(ids.priya, ids.random, 'member');

  // --- #general -------------------------------------------------------------
  addMessage(
    asThreadId('t_m_g1'),
    ids.general,
    ids.priya,
    'Welcome to **Brawn Studio** 👋\n\nThis is our shared space for updates, questions and small wins. A few house rules: be direct, be kind, and default to public channels so context doesn’t get trapped in one person’s inbox.',
    at(26),
  );
  like(ids.ada, asThreadId('t_m_g1'), at(25.6));
  like(ids.maya, asThreadId('t_m_g1'), at(25.5));
  like(ids.jonas, asThreadId('t_m_g1'), at(25.4));
  like(ids.sam, asThreadId('t_m_g1'), at(25.2));
  addMessage(asThreadId('t_m_g2'), asThreadId('t_m_g1'), ids.maya, 'Happy to be here! The new sidebar already feels like a calmer place to land.', at(25));
  addMessage(
    asThreadId('t_m_g3'),
    ids.general,
    ids.sam,
    'Quick tip for anyone new: press `⌘K` to jump between channels, or click any message timestamp to copy a link straight to its thread.',
    at(23),
  );
  like(ids.ada, asThreadId('t_m_g3'), at(22.9));

  // --- #engineering ---------------------------------------------------------
  addMessage(
    asThreadId('t_m_e1'),
    ids.engineering,
    ids.jonas,
    'Pushed the thread contract to the local package: **every domain object is a Threads node**, and typed Brawn links carry authorship, likes and memberships. Nothing lives in a parallel database.',
    at(5),
  );
  like(ids.ada, asThreadId('t_m_e1'), at(4.8));
  like(ids.sam, asThreadId('t_m_e1'), at(4.7));
  addMessage(
    asThreadId('t_m_e2'),
    asThreadId('t_m_e1'),
    ids.sam,
    'The notifications projection is clean too — re-running it produces the same set. Much easier to reason about than sender-side fan-out.',
    at(3.5),
  );
  addMessage(
    asThreadId('t_m_e3'),
    ids.engineering,
    ids.jonas,
    'One to watch: link fields are not indexed, so keep access rules and hot lookups out of link metadata. Use dedicated links for state and treat fields as descriptive.',
    at(2.2),
  );

  // --- #launch-room ---------------------------------------------------------
  addMessage(
    asThreadId('t_m_l1'),
    ids.launch,
    ids.priya,
    'Launch review is **Thursday at 10:00**. Current risks: pricing copy, onboarding empty states, and the invite flow. Add anything missing below — no slides, just the sharpest unresolved decision.',
    at(25),
  );
  like(ids.ada, asThreadId('t_m_l1'), at(24.5));
  addMessage(
    asThreadId('t_m_l2'),
    asThreadId('t_m_l1'),
    ids.jonas,
    'Invite flow: we need to show clearly that private channels are **not part of this release**. Public-by-default should be a feature, not a surprise.',
    at(24),
  );
  like(ids.priya, asThreadId('t_m_l2'), at(23.8));
  addMessage(
    asThreadId('t_m_l3'),
    ids.launch,
    ids.maya,
    'I’ll bring two onboarding variations: one starts with a channel, one starts with a person. My bet is the person-first version converts better.',
    at(21),
  );
  addMessage(asThreadId('t_m_l4'), asThreadId('t_m_l3'), ids.ada, 'Person-first gets my vote. It makes the product feel like a place with people in it before it asks for a channel name.', at(20));

  // --- #random --------------------------------------------------------------
  addMessage(
    asThreadId('t_m_r1'),
    ids.random,
    ids.maya,
    'What’s everyone listening to while shipping today? I’ve had the same four songs on repeat since Tuesday.',
    at(6),
  );
  addMessage(asThreadId('t_m_r2'), asThreadId('t_m_r1'), ids.jonas, 'A very earnest mix of piano and rain sounds. It’s either focus or a nap, no in-between.', at(5.5));

  // --- #design-critique -----------------------------------------------------
  addMessage(
    asThreadId('t_m_d1'),
    ids.design,
    ids.maya,
    'Morning team — first pass of the **new workspace sidebar** is in the thread below. I’m especially unsure how the channel list feels when someone is in twelve channels. Could use your eyes.',
    at(26),
  );
  like(ids.ada, asThreadId('t_m_d1'), at(25.8));
  like(ids.priya, asThreadId('t_m_d1'), at(25.7));
  like(ids.jonas, asThreadId('t_m_d1'), at(25.6));

  addMessage(
    asThreadId('t_m_d1_a'),
    asThreadId('t_m_d1'),
    ids.ada,
    'The hierarchy reads really well already. One idea: keep unread counts on the right, but let the **channel name itself** carry the weight when something needs attention. That way the badge can stay quiet.',
    at(25),
  );
  like(ids.maya, asThreadId('t_m_d1_a'), at(24.9));
  like(ids.priya, asThreadId('t_m_d1_a'), at(24.8));

  addMessage(
    asThreadId('t_m_d1_a_1'),
    asThreadId('t_m_d1_a'),
    ids.maya,
    'Ooh, I like that. I mocked a version where the badge is just a small dot until there are three or more unread messages. Nested replies make this so much easier to explain — each idea can live under the message it responds to. @ada',
    at(24),
    { mentions: [ids.ada] },
  );
  like(ids.ada, asThreadId('t_m_d1_a_1'), at(23.8));

  addMessage(
    asThreadId('t_m_d1_a_1_a'),
    asThreadId('t_m_d1_a_1'),
    ids.ada,
    'Yes — and because every reply is its own thread, we can keep going deeper without losing the plot. Let’s try it in tomorrow’s build.',
    at(23.3),
  );

  addMessage(
    asThreadId('t_m_d1_j'),
    asThreadId('t_m_d1'),
    ids.jonas,
    'One engineering constraint: we should virtualize the timeline before we add any more visual flourish. The flat message list is cheap; it’s the recursive thread pane that needs care. @maya',
    at(24.5),
    { mentions: [ids.maya] },
  );
  like(ids.ada, asThreadId('t_m_d1_j'), at(24.3));
  like(ids.maya, asThreadId('t_m_d1_j'), at(24.2));

  addMessage(
    asThreadId('t_m_d2'),
    ids.design,
    ids.ada,
    'Small copy pass on the empty state: “Start the conversation” feels friendlier than “No messages yet”. I’ve pushed the change to the prototype branch.',
    at(3),
  );
  like(ids.maya, asThreadId('t_m_d2'), at(2.9));
  like(ids.priya, asThreadId('t_m_d2'), at(2.8));

  addMessage(
    asThreadId('t_m_d2_s'),
    asThreadId('t_m_d2'),
    ids.sam,
    'Pulled it — the empty state feels much calmer now. Nice one. One tiny thing: the icon is a touch too large next to the text.',
    at(1),
  );

  addMessage(
    asThreadId('t_m_d3'),
    ids.design,
    ids.priya,
    'Quick reminder: **launch review is Thursday at 10:00**. Please add open questions to the launch-room thread before Wednesday EOD. No slides — just bring the sharpest unresolved decision.',
    at(2),
  );
  like(ids.ada, asThreadId('t_m_d3'), at(1.9));

  addMessage(
    asThreadId('t_m_d4'),
    ids.design,
    ids.jonas,
    '@ada could you take a look at the composer focus state when you have a minute? I think the send button is losing its label in dark mode.',
    at(0.75),
    { mentions: [ids.ada] },
  );

  // --- Read markers for Ada -------------------------------------------------
  // General is fully read; engineering and design have unread messages; launch
  // is fully read. Random is intentionally not joined.
  const marker = (channelId: ThreadId, lastReadThread: ThreadId, hoursAgo: number): void => {
    addLink('readMarker', ids.ada, channelId, at(hoursAgo), {
      lastReadAt: at(hoursAgo),
      lastReadThread,
    });
  };
  marker(ids.general, asThreadId('t_m_g3'), 22.5);
  marker(ids.design, asThreadId('t_m_d2'), 2.5);
  marker(ids.engineering, asThreadId('t_m_e1'), 4.5);
  marker(ids.launch, asThreadId('t_m_l4'), 19);

  const snapshot: WorkspaceSnapshot = {
    version: 1,
    orgId: ids.org,
    threads: Object.fromEntries(threadMap.entries()),
    links: links.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    revision: 1,
  };
  return snapshot;
}

export function seedBrawnSnapshot(nowMs = Date.now(), currentMemberId = ids.ada): BrawnSnapshot {
  return { ...createSeedSnapshot(nowMs), currentMemberId };
}

export const seedIds = ids;
