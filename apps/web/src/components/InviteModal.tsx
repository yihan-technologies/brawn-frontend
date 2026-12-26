import { useMemo, useState } from 'react';
import { Check, Copy, Link2, ShieldCheck } from 'lucide-react';
import { PACKAGE_ID, type BrawnSnapshot } from '@brawn/core';
import { Modal } from './Modal';
import { copyText } from '../lib/clipboard';
import { useBrawnWorkspace } from '../lib/store';
import { useToast } from '../lib/toast';

export function InviteModal({ data, onClose }: { data: BrawnSnapshot; onClose: () => void }) {
  const { notify } = useToast();
  const { mode, live } = useBrawnWorkspace();
  const [copied, setCopied] = useState(false);
  const orgName = (() => {
    const org = data.threads[data.orgId];
    return org?.contentType === 'brawn.org.1' ? org.body.name : 'this workspace';
  })();

  const workspaceLink = useMemo(() => {
    const url = new URL(window.location.href);
    url.hash = `#/invite?org=${encodeURIComponent(data.orgId)}`;
    return url.toString();
  }, [data.orgId]);

  async function copy(): Promise<void> {
    const ok = await copyText(workspaceLink);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      notify('Workspace link copied.', 'success');
    } else {
      notify('Couldn’t reach the clipboard. Select the link and copy it manually.', 'error');
    }
  }

  return (
    <Modal
      title={mode === 'live' ? 'Share this Brawn workspace' : 'Invite people to Brawn'}
      subtitle={
        mode === 'live'
          ? 'This workspace is live on Comunitis. New members need a registered account with access to this Comuniti.'
          : 'Share the workspace, or use the identity details below when connecting another client.'
      }
      onClose={onClose}
      footer={
        <button type="button" className="primary-button" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="invite-card">
        <span className="invite-card__icon" aria-hidden="true">
          <Link2 size={20} />
        </span>
        <div>
          <h3>Workspace link</h3>
          <p>
            {mode === 'live'
              ? 'Opens Brawn. It does not grant access to the Comuniti by itself.'
              : 'Open the local preview with this workspace’s org root selected.'}
          </p>
        </div>
      </div>
      <div className="copy-row">
        <input
          className="text-input"
          readOnly
          value={workspaceLink}
          aria-label="Workspace link"
          onFocus={(event) => event.currentTarget.select()}
        />
        <button type="button" className="secondary-button" onClick={() => void copy()}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      <dl className="identity-list">
        <div>
          <dt>Workspace</dt>
          <dd>{orgName}</dd>
        </div>
        {mode === 'live' && live ? (
          <div>
            <dt>Comuniti ID</dt>
            <dd>
              <code>{live.comunitiID}</code>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Org root thread</dt>
          <dd>
            <code>{data.orgId}</code>
          </dd>
        </div>
        <div>
          <dt>Package</dt>
          <dd>
            <code>{PACKAGE_ID}</code>
          </dd>
        </div>
      </dl>

      {mode === 'live' && live ? (
        <div className="callout callout--warning">
          <ShieldCheck size={17} aria-hidden="true" />
          <div>
            <strong>This link does not grant access</strong>
            <p>
              Register the person’s account in Comuniti <code>{live.comunitiID}</code> and grant them the Brawn
              member role on object type 3000 with a signed root-config update. Self-serve invite redemption is
              not built yet. They connect from the Connection dialog with their own signing key.
            </p>
          </div>
        </div>
      ) : (
        <div className="callout callout--warning">
          <ShieldCheck size={17} aria-hidden="true" />
          <div>
            <strong>Preview mode</strong>
            <p>
              This browser build runs on a local Brawn store. Live invites bind a Comunitis account to a member
              thread; account onboarding, device pairing and recovery are tracked separately in the feature
              checklist and are not claimed as complete here.
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
