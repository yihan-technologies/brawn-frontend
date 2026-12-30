import type { WorkspaceRole } from './constants';

/**
 * User-facing capabilities shown on the Permissions settings page. Enforcement
 * happens server-side through Comunitis resource-policy expressions; this table
 * is only the shared explanation of what each Slack-style role grants.
 */
export const WORKSPACE_CAPABILITIES = [
  { id: 'view', label: 'View workspace content' },
  { id: 'post', label: 'Post and reply' },
  { id: 'create_channels', label: 'Create channels' },
  { id: 'manage_channels', label: 'Manage channels and membership' },
  { id: 'manage_members', label: 'Invite and manage members' },
  { id: 'manage_roles', label: 'Grant admin and owner roles' },
  { id: 'manage_settings', label: 'Manage access, encryption and key managers' },
] as const;

export type WorkspaceCapability = (typeof WORKSPACE_CAPABILITIES)[number]['id'];

export const ROLE_CAPABILITIES: Record<WorkspaceRole, readonly WorkspaceCapability[]> = {
  owner: [
    'view', 'post', 'create_channels', 'manage_channels', 'manage_members', 'manage_roles', 'manage_settings',
  ],
  admin: [
    'view', 'post', 'create_channels', 'manage_channels', 'manage_members', 'manage_settings',
  ],
  member: ['view', 'post', 'create_channels'],
  guest: ['view', 'post'],
};

export const ROLE_DESCRIPTIONS: Record<WorkspaceRole, string> = {
  owner: 'Full control, including promoting admins, ownership safeguards and encryption policy.',
  admin: 'Can manage people, public channels, invitations and workspace settings.',
  member: 'Can create channels and take part in channels they join.',
  guest: 'Can only access channels they are explicitly added to.',
};

export function roleCan(role: WorkspaceRole, capability: WorkspaceCapability): boolean {
  return ROLE_CAPABILITIES[role].includes(capability);
}

export function isWorkspaceRole(value: string): value is WorkspaceRole {
  return value === 'owner' || value === 'admin' || value === 'member' || value === 'guest';
}
