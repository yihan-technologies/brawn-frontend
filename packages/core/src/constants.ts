/** Wire contract shared with comunitis-package-brawn. Keep in sync with brawn/constants.go and testdata/contract.json. */
export const PACKAGE_ID = 'io.comunitis.brawn' as const;
export const SCHEMA_VERSION = 1 as const;

export const THREAD_OBJECT_TYPE = 3000;
export const THREAD_CHILD_LINK_TYPE = 3000;

export const LINK_TYPES = {
  channelMember: 5000,
  contentAuthor: 5001,
  like: 5002,
  mention: 5003,
  notificationSubject: 5004,
  notificationRead: 5005,
  readMarker: 5006,
  inboxOwner: 5007,
  workspaceMember: 5008,
  memberAccount: 5009,
} as const;

export type LinkRelation = keyof typeof LINK_TYPES;

export const LINK_NAMES: Record<LinkRelation, string> = {
  channelMember: 'brawn.channel.member',
  contentAuthor: 'brawn.content.author',
  like: 'brawn.like',
  mention: 'brawn.mention',
  notificationSubject: 'brawn.notification.subject',
  notificationRead: 'brawn.notification.read',
  readMarker: 'brawn.read.marker',
  inboxOwner: 'brawn.inbox.owner',
  workspaceMember: 'brawn.workspace.member',
  memberAccount: 'brawn.member.account',
};

export const LINK_FIELD_IDS = {
  channelMember: { role: 1, notify: 2, joinedAt: 3 },
  readMarker: { lastReadAt: 1, lastReadThread: 2 },
  workspaceMember: { role: 1 },
} as const;

export const WORKSPACE_ROLES = ['owner', 'admin', 'member', 'guest'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const CHANNEL_VISIBILITY_SETTING = {
  public: '',
  private: 'brawn.visibility=private',
} as const;
export type ChannelVisibility = keyof typeof CHANNEL_VISIBILITY_SETTING;

export const CONTENT_TYPES = {
  org: 'brawn.org.1',
  directory: 'brawn.directory.1',
  channel: 'brawn.channel.1',
  member: 'brawn.member.1',
  message: 'brawn.message.1',
  inbox: 'brawn.inbox.1',
  notification: 'brawn.notification.1',
} as const;

export type ContentType = (typeof CONTENT_TYPES)[keyof typeof CONTENT_TYPES];

export const MESSAGE_FORMAT_MARKDOWN = 'brawn.markdown.1' as const;

export const DIRECTORY_KINDS = ['channels', 'members', 'notifications'] as const;
export type DirectoryKind = (typeof DIRECTORY_KINDS)[number];

export const CHANNEL_ROLES = ['member', 'moderator'] as const;
export type ChannelRole = (typeof CHANNEL_ROLES)[number];

export const NOTIFY_LEVELS = ['all', 'mentions', 'muted'] as const;
export type NotifyLevel = (typeof NOTIFY_LEVELS)[number];

export const MESSAGE_STATES = ['active', 'deleted'] as const;
export type MessageState = (typeof MESSAGE_STATES)[number];

export const NOTIFICATION_KINDS = ['mention', 'reply', 'channel'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const LIMITS = {
  bodyBytes: 65000,
  orgName: 80,
  channelName: 64,
  channelTopic: 250,
  channelPurpose: 500,
  memberHandle: 32,
  memberName: 80,
  memberTitle: 120,
  memberBio: 500,
  statusText: 100,
  messageText: 40000,
} as const;
