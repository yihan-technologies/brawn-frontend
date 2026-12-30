import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  LockKeyhole,
  Mail,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCog,
} from 'lucide-react';
import {
  ROLE_CAPABILITIES,
  ROLE_DESCRIPTIONS,
  WORKSPACE_CAPABILITIES,
  WORKSPACE_ROLES,
  getChannels,
  getMembers,
  getOrg,
  getWorkspaceRole,
  type BrawnSnapshot,
  type MemberView,
  type ThreadId,
  type WorkspaceRole,
} from '@brawn/core';
import {
  base64UrlEncode,
  createEmailInvite,
  createMagicInvite,
  listEmailInvites,
  listMagicInvites,
  liveErrorMessage,
  loadLiveAccess,
  primaryBrawnManager,
  revokeEmailInvite,
  revokeMagicInvite,
  saveAccessPolicy,
  signupPageUrl,
  type CreatedMagicInvite,
  type LiveAccessSnapshot,
  type LiveInvitationSummary,
  type LiveKeyManagerInfo,
} from '@brawn/live';
import { useBrawnSnapshot, useBrawnStore, useBrawnWorkspace } from '../lib/store';
import { useToast } from '../lib/toast';
import { copyText } from '../lib/clipboard';

export type SettingsTab = 'permissions' | 'encryption' | 'access';

const TAB_LABELS: Array<{ id: SettingsTab; label: string; hint: string }> = [
  { id: 'permissions', label: 'Permissions', hint: 'Roles and channel access' },
  { id: 'encryption', label: 'Encryption', hint: 'Level 1 and key managers' },
  { id: 'access', label: 'Access', hint: 'Signup and invitations' },
];

function formatDate(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function SettingsTabs({ tab, onChange }: { tab: SettingsTab; onChange: (tab: SettingsTab) => void }) {
  return (
    <div className="settings-tabs" role="tablist" aria-label="Workspace settings">
      {TAB_LABELS.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={tab === item.id}
          className={`settings-tab ${tab === item.id ? 'is-active' : ''}`}
          onClick={() => onChange(item.id)}
        >
          <strong>{item.label}</strong>
          <span>{item.hint}</span>
        </button>
      ))}
    </div>
  );
}

function PermissionsSettings({ data }: { data: BrawnSnapshot }) {
  const store = useBrawnStore();
  const { notify } = useToast();
  const [busy, setBusy] = useState<ThreadId | null>(null);
  const members = useMemo(() => getMembers(data), [data]);
  const channels = useMemo(() => getChannels(data), [data]);
  const currentRole = getWorkspaceRole(data, data.currentMemberId);
  const canChange = currentRole === 'owner' || currentRole === 'admin';

  async function changeRole(member: MemberView, role: WorkspaceRole): Promise<void> {
    setBusy(member.id);
    try {
      await store.setWorkspaceRole(member.id, role);
      notify(`${member.displayName} is now ${role}.`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not change that role.', 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="settings-stack">
      <div className="callout settings-callout">
        <ShieldCheck size={17} aria-hidden="true" />
        <div>
          <strong>Enforced by Comunitis, configured here</strong>
          <p>
            Slack-style roles are stored as signed member links. The package’s signed policy expressions evaluate every read, write and
            link server-side; the UI is only a guide. Your role: <strong>{currentRole}</strong>.
          </p>
        </div>
      </div>

      <section className="settings-card">
        <div className="settings-card__head">
          <div>
            <h2>Workspace roles</h2>
            <p>Owners keep control of ownership and encryption. Admins manage people, channels and settings.</p>
          </div>
          <UserCog size={20} aria-hidden="true" />
        </div>
        <div className="settings-table-wrap">
          <table className="settings-table role-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Workspace role</th>
                <th>Access summary</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => {
                const role = getWorkspaceRole(data, member.id);
                const locked = !canChange || busy === member.id || (currentRole === 'admin' && (role === 'owner' || role === 'admin'));
                return (
                  <tr key={member.id}>
                    <td>
                      <div className="settings-person">
                        <span className={`settings-avatar settings-avatar--${member.accent}`} aria-hidden="true">
                          {member.initials}
                        </span>
                        <span>
                          <strong>{member.displayName}</strong>
                          <small>@{member.handle}{member.isCurrent ? ' · you' : ''}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <select
                        className="select-input"
                        value={role}
                        aria-label={`Role for ${member.displayName}`}
                        disabled={locked}
                        onChange={(event) => void changeRole(member, event.target.value as WorkspaceRole)}
                      >
                        {WORKSPACE_ROLES.filter((candidate) => currentRole === 'owner' || (candidate !== 'owner' && candidate !== 'admin')).map((candidate) => (
                          <option key={candidate} value={candidate}>{candidate[0]!.toUpperCase() + candidate.slice(1)}</option>
                        ))}
                      </select>
                    </td>
                    <td className="settings-muted">{ROLE_DESCRIPTIONS[role]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="settings-card">
        <div className="settings-card__head">
          <div>
            <h2>Role capabilities</h2>
            <p>Fixed Slack-style role bundles. Custom roles can be added without changing the enforcement contract.</p>
          </div>
        </div>
        <div className="settings-table-wrap">
          <table className="settings-table capability-table">
            <thead>
              <tr>
                <th>Capability</th>
                {WORKSPACE_ROLES.map((role) => <th key={role}>{role}</th>)}
              </tr>
            </thead>
            <tbody>
              {WORKSPACE_CAPABILITIES.map((capability) => (
                <tr key={capability.id}>
                  <td>{capability.label}</td>
                  {WORKSPACE_ROLES.map((role) => (
                    <td key={role} className="capability-cell">
                      {ROLE_CAPABILITIES[role].includes(capability.id) ? (
                        <Check size={16} aria-label={`${role} can ${capability.label}`} />
                      ) : (
                        <span aria-label={`${role} cannot ${capability.label}`}>—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="settings-card">
        <div className="settings-card__head">
          <div>
            <h2>Channel access</h2>
            <p>Public channels are available to members. Guests and private-channel access are granted per channel.</p>
          </div>
        </div>
        <div className="settings-channel-grid">
          {channels.map((channel) => {
            const memberIds = data.links
              .filter((link) => link.relation === 'channelMember' && link.to === channel.id)
              .map((link) => link.from);
            return (
              <div key={channel.id} className="settings-channel">
                <strong>#{channel.name}</strong>
                <span className="settings-muted">{memberIds.length} channel {memberIds.length === 1 ? 'member' : 'members'}</span>
                <div className="settings-chip-row">
                  {memberIds.slice(0, 5).map((id) => {
                    const member = members.find((candidate) => candidate.id === id);
                    return member ? <span key={id} className="settings-chip">{member.displayName}</span> : null;
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function EncryptionSettings({ data }: { data: BrawnSnapshot }) {
  const { live, mode } = useBrawnWorkspace();
  const { notify } = useToast();
  const [snapshot, setSnapshot] = useState<LiveAccessSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('brawn');
  const [version, setVersion] = useState('1.0.0');
  const [publicKey, setPublicKey] = useState('');
  const [managerLevel, setManagerLevel] = useState(1);
  const [managerMode, setManagerMode] = useState<'service' | 'key'>('service');
  const [approval, setApproval] = useState(50);
  const [makeDefault, setMakeDefault] = useState(true);
  const [activating, setActivating] = useState(false);

  const refresh = useCallback(async () => {
    if (!live) {
      setSnapshot(null);
      return;
    }
    setLoading(true);
    setError('');
    try {
      setSnapshot(await loadLiveAccess(live));
    } catch (loadError) {
      setError(liveErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [live]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function registerManager(): Promise<void> {
    if (!live) return;
    if (!name.trim() || !version.trim() || !publicKey.trim()) {
      setError('Name, version and public key are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const lines = [
        `keymanager.enable: ${name.trim()} | ${version.trim()} | ${publicKey.trim()} | ${managerLevel} | ${managerMode} | ${Math.min(100, Math.max(1, approval))}`,
      ];
      if (makeDefault) lines.push(`keymanager.default: ${name.trim()} | ${version.trim()} | ${managerLevel}`);
      await live.client.rootObjectWrite(lines.join('\n'), { comunitiID: live.comunitiID, timeout: 60_000 });
      notify('Key-manager binding saved to Comunitis root configuration.', 'success');
      setPublicKey('');
      await refresh();
    } catch (saveError) {
      setError(liveErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function activateProtectedPayload(): Promise<void> {
    if (!live) return;
    setActivating(true);
    setError('');
    try {
      await live.client.rootObjectWrite('object.field.encryption: 3000 | 4 | 1', {
        comunitiID: live.comunitiID,
        timeout: 60_000,
      });
      notify('Level 1 protected payload enabled. Existing plaintext threads stay readable until migrated.', 'success');
      await refresh();
    } catch (activateError) {
      setError(`${liveErrorMessage(activateError)} — the installed Threads package must declare protectedBody (field 4).`);
    } finally {
      setActivating(false);
    }
  }

  const manager = snapshot ? primaryBrawnManager(snapshot) : undefined;
  const protectedField = snapshot?.encryptedFields.some(
    (field) => field.objectTypeID === 3000 && field.fieldID === 4 && field.level <= 1,
  );

  return (
    <div className="settings-stack">
      <div className="encryption-hero">
        <span className="encryption-hero__icon" aria-hidden="true"><LockKeyhole size={24} /></span>
        <div>
          <p className="eyebrow">Workspace content protection</p>
          <h2>Level 1 is the default target</h2>
          <p>
            Brawn never falls back to plaintext when a workspace requires encryption. Both Comunitis key-manager modes are supported:
            service mode keeps field keys inside the manager; key mode delivers versioned keys to the client for in-memory encryption.
          </p>
        </div>
        <span className={`status-pill ${protectedField ? 'status-pill--ok' : 'status-pill--warn'}`}>
          {protectedField ? 'Protected payload active' : manager ? 'Key manager ready' : 'Setup required'}
        </span>
      </div>

      {mode !== 'live' ? (
        <div className="callout callout--warning">
          <KeyRound size={17} aria-hidden="true" />
          <div>
            <strong>Local preview cannot provision encryption</strong>
            <p>Connect live Comunitis to bind a key manager. This page never generates or stores a key manager’s private identity.</p>
          </div>
        </div>
      ) : null}

      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <section className="settings-card">
        <div className="settings-card__head">
          <div>
            <h2>Configured key managers</h2>
            <p>Live root-configuration bindings. Level 1 is used for Brawn’s protected payload (Threads type 3000, field 4).</p>
          </div>
          <button type="button" className="secondary-button secondary-button--small" onClick={() => void refresh()} disabled={!live || loading}>
            <RefreshCw size={14} /> {loading ? 'Checking…' : 'Refresh'}
          </button>
        </div>
        {!live ? (
          <div className="settings-empty">No live key managers in the local preview workspace.</div>
        ) : snapshot && snapshot.managers.length > 0 ? (
          <div className="manager-grid">
            {snapshot.managers.map((item) => (
              <article key={`${item.level}:${item.key}`} className="manager-card">
                <div className="manager-card__head">
                  <div>
                    <strong>{item.name}</strong>
                    <small>{item.version} · level {item.level}</small>
                  </div>
                  <span className={`status-pill status-pill--${item.mode === 'service' ? 'ok' : 'neutral'}`}>{item.mode} mode</span>
                </div>
                <code className="manager-key">{item.key}</code>
                <dl className="manager-facts">
                  <div><dt>Approval</dt><dd>{item.approvalPercent}%</dd></div>
                  <div><dt>Public-key invites</dt><dd>{item.inviteKey ? 'On' : 'Off'}</dd></div>
                  <div><dt>Email invites</dt><dd>{item.inviteEmail ? 'On' : 'Off'}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        ) : (
          <div className="settings-empty">No key-manager identity is bound in this Comuniti yet.</div>
        )}
      </section>

      <section className="settings-card">
        <div className="settings-card__head">
          <div>
            <h2>Bind a key manager</h2>
            <p>Enter the public identity printed by the manager. The operator still runs and backs up the service; Brawn only writes policy.</p>
          </div>
        </div>
        <div className="settings-form-grid">
          <label className="field">
            <span>Manager name</span>
            <input className="text-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="brawn" />
          </label>
          <label className="field">
            <span>Version</span>
            <input className="text-input" value={version} onChange={(event) => setVersion(event.target.value)} placeholder="1.0.0" />
          </label>
          <label className="field field--wide">
            <span>Public key (base58)</span>
            <input className="text-input mono-input" value={publicKey} onChange={(event) => setPublicKey(event.target.value)} placeholder="Key-manager identity public key" />
          </label>
          <label className="field">
            <span>Level</span>
            <select className="select-input" value={managerLevel} onChange={(event) => setManagerLevel(Number(event.target.value))}>
              {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>Level {level}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Encryption mode</span>
            <select className="select-input" value={managerMode} onChange={(event) => setManagerMode(event.target.value as 'service' | 'key')}>
              <option value="service">Service — keys stay in manager</option>
              <option value="key">Key — client encrypts in memory</option>
            </select>
          </label>
          <label className="field">
            <span>Approval threshold (%)</span>
            <input className="text-input" type="number" min={1} max={100} value={approval} onChange={(event) => setApproval(Number(event.target.value))} />
          </label>
          <label className="field field--wide settings-check">
            <input type="checkbox" checked={makeDefault} onChange={(event) => setMakeDefault(event.target.checked)} />
            <span>Make this the default manager for its level</span>
          </label>
        </div>
        <div className="settings-actions">
          <p className="settings-muted">
            {live
              ? 'Saving sends a signed root-configuration update. Only an owner/key with root-write authority succeeds; the server rejects everyone else.'
              : 'Connect live to save a manager binding.'}
          </p>
          <button type="button" className="primary-button" disabled={!live || saving} onClick={() => void registerManager()}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save manager binding'}
          </button>
        </div>
      </section>

      <section className="settings-card settings-card--compact">
        <div className="settings-card__head">
          <div>
            <h2>Protected payload status</h2>
            <p>
              <code>object.field.encryption: 3000 | 4 | 1</code> is the target. Brawn writes message and channel bodies only to field 4 when
              the Threads protected payload is active; routing metadata stays clear for policy enforcement.
            </p>
          </div>
        </div>
        <div className="settings-status-row">
          <span>Workspace: {getOrg(data).name}</span>
          <span>Encrypted fields detected: {snapshot?.encryptedFields.length ?? 0}</span>
          <span>Level 1 protected body: {protectedField ? 'active' : 'not active'}</span>
        </div>
        <div className="settings-actions">
          <p className="settings-muted">
            Activation is irreversible for new writes to the field: plaintext writes to field 4 are rejected. Existing field-1 threads
            remain readable for migration.
          </p>
          <button
            type="button"
            className="primary-button"
            disabled={!live || !manager || protectedField || activating}
            onClick={() => void activateProtectedPayload()}
          >
            <LockKeyhole size={15} /> {protectedField ? 'Level 1 active' : activating ? 'Activating…' : 'Activate level 1 payload'}
          </button>
        </div>
      </section>
    </div>
  );
}

function InvitationRow({
  invitation,
  onRevoke,
  busy,
}: {
  invitation: LiveInvitationSummary;
  onRevoke: () => void;
  busy: boolean;
}) {
  return (
    <div className="invitation-row">
      <div>
        <strong>{invitation.email ?? `Magic link · ${invitation.id.slice(0, 8)}…`}</strong>
        <small>
          {invitation.status} · expires {formatDate(invitation.expiresAt)}
          {invitation.scope ? ` · scope ${invitation.scope}` : ''}
        </small>
      </div>
      {invitation.status === 'pending' || invitation.status === 'claimed' ? (
        <button type="button" className="icon-button" onClick={onRevoke} disabled={busy} aria-label="Revoke invitation" title="Revoke">
          <Trash2 size={15} />
        </button>
      ) : null}
    </div>
  );
}

function AccessSettings({ data }: { data: BrawnSnapshot }) {
  const { live, mode } = useBrawnWorkspace();
  const { notify } = useToast();
  const org = getOrg(data);
  const [snapshot, setSnapshot] = useState<LiveAccessSnapshot | null>(null);
  const [emailSignup, setEmailSignup] = useState(false);
  const [emailInvites, setEmailInvites] = useState(false);
  const [magicLinks, setMagicLinks] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [magicScope, setMagicScope] = useState('{"role":"member"}');
  const [magicTtl, setMagicTtl] = useState(24);
  const [created, setCreated] = useState<CreatedMagicInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const [magicInvites, setMagicInvites] = useState<LiveInvitationSummary[]>([]);
  const [emailInvitesList, setEmailInvitesList] = useState<LiveInvitationSummary[]>([]);
  const [email, setEmail] = useState('');
  const [busyId, setBusyId] = useState('');
  const [creating, setCreating] = useState('');
  const [copiedOpen, setCopiedOpen] = useState(false);

  const manager: LiveKeyManagerInfo | undefined = snapshot ? primaryBrawnManager(snapshot) : undefined;
  const openSignupLink = useMemo(() => {
    if (!live || !manager) return '';
    const url = new URL(signupPageUrl());
    const params = new URLSearchParams();
    params.set('c', live.comunitiID);
    params.set('k', manager.key);
    params.set('n', base64UrlEncode(JSON.stringify(live.network)));
    url.hash = params.toString();
    return url.toString();
  }, [live, manager]);

  async function copyOpenLink(): Promise<void> {
    if (!openSignupLink) return;
    if (await copyText(openSignupLink)) {
      setCopiedOpen(true);
      window.setTimeout(() => setCopiedOpen(false), 1800);
      notify('Open signup link copied. Share it only when self-registration should be available.', 'success');
    }
  }

  const loadInvites = useCallback(async (mgr: LiveKeyManagerInfo) => {
    if (!live) return;
    const [magic, mail] = await Promise.all([
      listMagicInvites(live, mgr).catch(() => []),
      listEmailInvites(live, mgr).catch(() => []),
    ]);
    setMagicInvites(magic);
    setEmailInvitesList(mail);
  }, [live]);

  const refresh = useCallback(async () => {
    if (!live) return;
    setError('');
    try {
      const next = await loadLiveAccess(live);
      setSnapshot(next);
      const mgr = primaryBrawnManager(next);
      if (mgr) {
        setEmailSignup(mgr.signupEmail);
        setEmailInvites(mgr.inviteEmail);
        setMagicLinks(mgr.inviteKey);
        await loadInvites(mgr);
      }
    } catch (loadError) {
      setError(liveErrorMessage(loadError));
    }
  }, [live, loadInvites]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function savePolicy(): Promise<void> {
    if (!live || !manager) return;
    setSaving(true);
    setError('');
    try {
      await saveAccessPolicy(live, manager, { signupEmail: emailSignup, inviteEmail: emailInvites, magicLinks });
      notify('Access policy saved. Disabled methods reject new invitations immediately.', 'success');
      await refresh();
    } catch (saveError) {
      setError(liveErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function createMagic(): Promise<void> {
    if (!live || !manager) return;
    setCreating('magic');
    setError('');
    try {
      const result = await createMagicInvite(live, manager, {
        community: org.name,
        scope: magicScope.trim(),
        ttlHours: magicTtl,
      });
      setCreated(result);
      setCopied(false);
      notify('One-time public-key link created. Copy it now; the token is not shown again.', 'success');
      await loadInvites(manager);
    } catch (createError) {
      setError(liveErrorMessage(createError));
    } finally {
      setCreating('');
    }
  }

  async function createEmail(): Promise<void> {
    if (!live || !manager) return;
    const clean = email.trim();
    if (!clean) {
      setError('Enter the email address to invite.');
      return;
    }
    setCreating('email');
    setError('');
    try {
      await createEmailInvite(live, manager, { email: clean, community: org.name });
      setEmail('');
      notify(`Invitation sent to ${clean}.`, 'success');
      await loadInvites(manager);
    } catch (createError) {
      setError(liveErrorMessage(createError));
    } finally {
      setCreating('');
    }
  }

  async function copyMagic(): Promise<void> {
    if (!created) return;
    const ok = await copyText(created.link);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      notify('Magic link copied. Anyone with it can claim the single signup slot until it expires.', 'success');
    } else {
      setError('Could not copy the link. Select it and copy manually.');
    }
  }

  async function revoke(kind: 'magic' | 'email', id: string): Promise<void> {
    if (!live || !manager) return;
    setBusyId(id);
    setError('');
    try {
      if (kind === 'magic') await revokeMagicInvite(live, manager, id);
      else await revokeEmailInvite(live, manager, id);
      await loadInvites(manager);
    } catch (revokeError) {
      setError(liveErrorMessage(revokeError));
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="settings-stack">
      <div className="callout settings-callout">
        <Mail size={17} aria-hidden="true" />
        <div>
          <strong>Email and public-key onboarding</strong>
          <p>
            These switches write the key manager’s <code>keymanager.signup</code> and <code>keymanager.invite</code> grants. Turning
            them off closes issuance and redemption; existing members keep their own keys and recovery.
          </p>
        </div>
      </div>

      {mode !== 'live' || !manager ? (
        <div className="callout callout--warning">
          <Sparkles size={17} aria-hidden="true" />
          <div>
            <strong>{mode === 'live' ? 'Bind a key manager first' : 'Onboarding requires a live key manager'}</strong>
            <p>
              {mode === 'live'
                ? 'Open Encryption to bind or verify a level-1 key manager, then return here.'
                : 'The local preview cannot send email, mint single-use links or create Comunitis accounts. The controls below show the intended policy.'}
            </p>
          </div>
        </div>
      ) : null}

      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <section className="settings-card">
        <div className="settings-card__head">
          <div>
            <h2>Signup and invitation policy</h2>
            <p>{manager ? `${manager.name} ${manager.version} · level ${manager.level} · ${manager.mode} mode` : 'No live manager bound'}</p>
          </div>
          <button type="button" className="secondary-button secondary-button--small" onClick={() => void refresh()} disabled={!live}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
        <div className="toggle-list">
          <label className="toggle-row">
            <span>
              <strong>Open email signup</strong>
              <small>Anyone with the signup page can verify an email and create an account.</small>
            </span>
            <input type="checkbox" checked={emailSignup} disabled={!live || !manager} onChange={(event) => setEmailSignup(event.target.checked)} />
          </label>
          <label className="toggle-row">
            <span>
              <strong>Email invitations</strong>
              <small>Admins invite one address; the link is email-bound, single-use and expires after seven days.</small>
            </span>
            <input type="checkbox" checked={emailInvites} disabled={!live || !manager} onChange={(event) => setEmailInvites(event.target.checked)} />
          </label>
          <label className="toggle-row">
            <span>
              <strong>Public-key magic links</strong>
              <small>A bearer link is claimed by one browser-generated signing key and consumed once by the key manager.</small>
            </span>
            <input type="checkbox" checked={magicLinks} disabled={!live || !manager} onChange={(event) => setMagicLinks(event.target.checked)} />
          </label>
        </div>
        <div className="settings-actions">
          <p className="settings-muted">Disabling a method immediately makes its outstanding links unusable. Existing accounts are unaffected.</p>
          <button type="button" className="primary-button" disabled={!live || !manager || saving} onClick={() => void savePolicy()}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save access policy'}
          </button>
        </div>
        {emailSignup && openSignupLink ? (
          <div className="created-link">
            <div className="created-link__head">
              <strong>Open email signup link</strong>
              <span className="status-pill status-pill--ok">active</span>
            </div>
            <div className="copy-row">
              <input className="text-input mono-input" readOnly value={openSignupLink} aria-label="Open email signup link" onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="secondary-button" onClick={() => void copyOpenLink()}>
                {copiedOpen ? <Check size={15} /> : <Copy size={15} />} {copiedOpen ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="settings-hint">Share this with people you want to let verify an email and create an account without an invitation.</p>
          </div>
        ) : null}
      </section>

      <section className="settings-card">
        <div className="settings-card__head">
          <div>
            <h2>Public-key magic link</h2>
            <p>No email required. The recipient generates both keys locally; the key manager never receives a private key.</p>
          </div>
        </div>
        <div className="settings-form-grid">
          <label className="field field--wide">
            <span>Invitation scope (metadata for the workspace admin)</span>
            <input className="text-input mono-input" value={magicScope} onChange={(event) => setMagicScope(event.target.value)} placeholder='{"role":"member"}' />
          </label>
          <label className="field">
            <span>Expires in</span>
            <select className="select-input" value={magicTtl} onChange={(event) => setMagicTtl(Number(event.target.value))}>
              <option value={1}>1 hour</option>
              <option value={24}>24 hours</option>
              <option value={72}>3 days</option>
              <option value={168}>7 days</option>
            </select>
          </label>
          <div className="field settings-field-action">
            <span>&nbsp;</span>
            <button type="button" className="primary-button" disabled={!live || !manager || !magicLinks || creating === 'magic'} onClick={() => void createMagic()}>
              <Sparkles size={15} /> {creating === 'magic' ? 'Creating…' : 'Create single-use link'}
            </button>
          </div>
        </div>
        {!magicLinks && live && manager ? (
          <p className="settings-hint">Enable and save “Public-key magic links” before creating one.</p>
        ) : null}
        {created ? (
          <div className="created-link">
            <div className="created-link__head">
              <strong>Copy this link now</strong>
              <span className="status-pill status-pill--warn">shown once · expires {formatDate(created.expiresAt)}</span>
            </div>
            <div className="copy-row">
              <input className="text-input mono-input" readOnly value={created.link} aria-label="Single-use public-key signup link" onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="secondary-button" onClick={() => void copyMagic()}>
                {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="settings-hint">
              The token and network credential live in the URL fragment. The recipient creates the account with their own key; an admin
              still grants the workspace role shown in the scope.
            </p>
          </div>
        ) : null}
        {magicInvites.length > 0 ? (
          <div className="invitation-list">
            {magicInvites.map((invitation) => (
              <InvitationRow key={invitation.id} invitation={invitation} busy={busyId === invitation.id} onRevoke={() => void revoke('magic', invitation.id)} />
            ))}
          </div>
        ) : null}
      </section>

      <section className="settings-card">
        <div className="settings-card__head">
          <div>
            <h2>Email invitations</h2>
            <p>Sent by the configured key-manager SMTP service. The invited address must match during signup.</p>
          </div>
        </div>
        <div className="inline-form">
          <label className="field">
            <span>Email address</span>
            <input className="text-input" type="email" value={email} disabled={!live || !manager || !emailInvites} onChange={(event) => setEmail(event.target.value)} placeholder="person@example.com" />
          </label>
          <button type="button" className="primary-button" disabled={!live || !manager || !emailInvites || creating === 'email'} onClick={() => void createEmail()}>
            <Mail size={15} /> {creating === 'email' ? 'Sending…' : 'Send invitation'}
          </button>
        </div>
        {emailInvitesList.length > 0 ? (
          <div className="invitation-list">
            {emailInvitesList.map((invitation) => (
              <InvitationRow key={invitation.id} invitation={invitation} busy={busyId === invitation.id} onRevoke={() => void revoke('email', invitation.id)} />
            ))}
          </div>
        ) : (
          <div className="settings-empty">No email invitations yet.</div>
        )}
      </section>
    </div>
  );
}

export function SettingsPage({
  tab,
  onTabChange,
}: {
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
}) {
  const data = useBrawnSnapshot();
  return (
    <section className="panel-page settings-page" aria-label="Workspace settings">
      <header className="panel-header settings-header">
        <div>
          <p className="eyebrow">Workspace administration</p>
          <h1 className="panel-title">Settings</h1>
          <p className="panel-subtitle">Comunitis-enforced permissions, default encryption and self-serve access.</p>
        </div>
        <SettingsTabs tab={tab} onChange={onTabChange} />
      </header>
      <div className="settings-body">
        {tab === 'permissions' ? <PermissionsSettings data={data} /> : null}
        {tab === 'encryption' ? <EncryptionSettings data={data} /> : null}
        {tab === 'access' ? <AccessSettings data={data} /> : null}
      </div>
    </section>
  );
}
