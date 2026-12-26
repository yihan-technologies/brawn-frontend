import type { BodyByContentType } from './contract';
import type { ChannelRole, ContentType, LinkRelation, NotificationKind, NotifyLevel } from './constants';

export type ThreadId = string & { readonly __brand: 'ThreadId' };

export function asThreadId(value: string): ThreadId {
  return value as ThreadId;
}

type ThreadRecordFor<T extends ContentType> = {
  id: ThreadId;
  contentType: T;
  body: BodyByContentType[T];
  parentId?: ThreadId;
  createdAt: string;
  updatedAt?: string;
};

export type ThreadRecord = { [K in ContentType]: ThreadRecordFor<K> }[ContentType];

export interface LinkRecord {
  id: string;
  relation: LinkRelation;
  from: ThreadId;
  to: ThreadId;
  fields?: Record<string, string>;
  createdAt: string;
}

export interface ChannelMemberFields {
  role: ChannelRole;
  notify: NotifyLevel;
  /** RFC 3339 timestamp for when this membership began. */
  joinedAt?: string;
}

export interface ReadMarkerFields {
  lastReadAt: string;
  lastReadThread?: ThreadId;
}

export interface WorkspaceSnapshot {
  version: 1;
  orgId: ThreadId;
  threads: Record<string, ThreadRecord>;
  links: LinkRecord[];
  revision: number;
}

export interface BrawnSnapshot extends WorkspaceSnapshot {
  currentMemberId: ThreadId;
}
