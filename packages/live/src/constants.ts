/** Live Comunitis transport constants for Brawn. */
import { LINK_TYPES, THREAD_OBJECT_TYPE } from '@brawn/core';

// Policy expressions / ACL links (Brawn 0.2.5) and protectedBody field 4
// (Threads 1.1.0) are released package tags fetched by live integration.
export const BRAWN_VERSION = '0.2.5';
export const THREADS_VERSION = '1.1.0';
export const BRAWN_REPO = 'https://github.com/yihan-technologies/comunitis-package-brawn';
export const THREADS_REPO = 'https://github.com/yihan-technologies/comunitis-package-threads';

/** Pinned maintainer keys from the release manifests. */
export const TRUSTED_PACKAGE_KEYS: Record<string, string> = {
  'io.comunitis.brawn': 'GfDUAjr3ZsjJfiP4oCReTBqd9YyrZNo7sJCK2zy7Mv2z',
  'io.comunitis.threads': '89ekDXKckiPAfR2qPGZrVzS5Usrcb6b7AqHoHKmJr5sN',
};

export const THREADS_CHILD_LINK = 3000;

export const LINK_TYPE_TO_RELATION: Record<number, keyof typeof LINK_TYPES> = {
  [LINK_TYPES.channelMember]: 'channelMember',
  [LINK_TYPES.contentAuthor]: 'contentAuthor',
  [LINK_TYPES.like]: 'like',
  [LINK_TYPES.mention]: 'mention',
  [LINK_TYPES.notificationSubject]: 'notificationSubject',
  [LINK_TYPES.notificationRead]: 'notificationRead',
  [LINK_TYPES.readMarker]: 'readMarker',
  [LINK_TYPES.inboxOwner]: 'inboxOwner',
  [LINK_TYPES.workspaceMember]: 'workspaceMember',
  [LINK_TYPES.memberAccount]: 'memberAccount',
};

/**
 * Link types loaded eagerly from every workspace. ACL links 5008/5009 are
 * intentionally absent: older published Brawn releases do not declare them,
 * and graph queries against an undeclared link type fail. They are read only
 * when a client feature explicitly needs ACL data.
 */
export const BRAWN_LINK_TYPE_IDS = [
  LINK_TYPES.channelMember,
  LINK_TYPES.contentAuthor,
  LINK_TYPES.like,
  LINK_TYPES.mention,
  LINK_TYPES.notificationSubject,
  LINK_TYPES.notificationRead,
  LINK_TYPES.readMarker,
  LINK_TYPES.inboxOwner,
];

export interface LinkLoadSpec {
  linkTypeId: number;
  dir: 'from' | 'to';
}

/**
 * Which traversal direction to fetch for each link type on each Brawn content
 * type. Never-deleted links (child, author, inbox owner) are read from their
 * source side. Deletable state links (membership, likes, mentions, read state,
 * notification subject/read) are read from their target side (`dir=to`):
 * Comunitis keeps the FROM-side cache row visible after a link delete while the
 * TO-side row is flagged deleted, so only the target side reflects unlikes,
 * leaves, unreads and removed mentions correctly.
 */
export const LINK_LOAD_PLAN: Record<string, LinkLoadSpec[]> = {
  'brawn.org.1': [],
  'brawn.directory.1': [{ linkTypeId: THREADS_CHILD_LINK, dir: 'to' }],
  'brawn.channel.1': [
    { linkTypeId: THREADS_CHILD_LINK, dir: 'to' },
    { linkTypeId: LINK_TYPES.contentAuthor, dir: 'from' },
    { linkTypeId: LINK_TYPES.channelMember, dir: 'to' },
    { linkTypeId: LINK_TYPES.readMarker, dir: 'to' },
  ],
  'brawn.message.1': [
    { linkTypeId: THREADS_CHILD_LINK, dir: 'to' },
    { linkTypeId: LINK_TYPES.contentAuthor, dir: 'from' },
    { linkTypeId: LINK_TYPES.like, dir: 'to' },
  ],
  // Mentions are synthesized from message text + member handles because the
  // mention link query is unreliable after writes on member threads.
  'brawn.member.1': [{ linkTypeId: LINK_TYPES.inboxOwner, dir: 'from' }],
  'brawn.inbox.1': [{ linkTypeId: THREADS_CHILD_LINK, dir: 'to' }],
  'brawn.notification.1': [
    { linkTypeId: THREADS_CHILD_LINK, dir: 'to' },
    { linkTypeId: LINK_TYPES.notificationRead, dir: 'to' },
  ],
};

export const THREAD_OBJECT = THREAD_OBJECT_TYPE;
