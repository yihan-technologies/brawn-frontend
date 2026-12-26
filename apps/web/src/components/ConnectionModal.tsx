import { useState, type ChangeEvent } from 'react';
import {
  Cable,
  Check,
  Copy,
  Download,
  KeyRound,
  RadioTower,
  Server,
  ShieldAlert,
  Unplug,
} from 'lucide-react';
import {
  exportLiveConnectionBundle,
  liveErrorMessage,
  parseNetworkCredential,
  type LiveConnection,
} from '@brawn/live';
import { Modal } from './Modal';
import { copyText } from '../lib/clipboard';
import { useBrawnWorkspace } from '../lib/store';
import { useToast } from '../lib/toast';

type Tab = 'existing' | 'create';

const EMPTY_SAMPLE = `{
  "name": "My Comunitis network",
  "rootComunitiID": "…",
  "client": {
    "addresses": ["/ip4/127.0.0.1/tcp/…/ws/p2p/…"],
    "discoveryKey": "…",
    "psk": ""
  }
}`;

export function ConnectionModal({
  onClose,
  onConnected,
  onDisconnected,
}: {
  onClose: () => void;
  onConnected?: (connection: LiveConnection) => void;
  onDisconnected?: () => void;
}) {
  const { live, connecting, connectExisting, createWorkspace, disconnect } = useBrawnWorkspace();
  const { notify } = useToast();
  const [tab, setTab] = useState<Tab>('existing');
  const [networkJson, setNetworkJson] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [comunitiID, setComunitiID] = useState('');
  const [rootId, setRootId] = useState('');
  const [orgName, setOrgName] = useState('');
  const [username, setUsername] = useState('admin');
  const [adminName, setAdminName] = useState('');
  const [adminHandle, setAdminHandle] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const bundle = live ? exportLiveConnectionBundle(live) : '';

  async function loadFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setNetworkJson(text);
      setError('');
    } catch {
      setError('Could not read that credential file.');
    } finally {
      event.target.value = '';
    }
  }

  async function submitExisting(): Promise<void> {
    setError('');
    try {
      const network = parseNetworkCredential(networkJson);
      const connection = await connectExisting({
        network,
        privateKey,
        comunitiID,
        ...(rootId.trim() ? { rootId: rootId.trim() } : {}),
      });
      notify(
        connection.createdWorkspace
          ? 'Live workspace created on Comunitis.'
          : `Connected live to Comuniti ${connection.comunitiID}.`,
        'success',
      );
      onConnected?.(connection);
      onClose();
    } catch (submitError) {
      setError(liveErrorMessage(submitError));
    }
  }

  async function submitCreate(): Promise<void> {
    setError('');
    try {
      const network = parseNetworkCredential(networkJson);
      const connection = await createWorkspace({
        network,
        orgName,
        username,
        ...(adminName.trim() ? { adminName: adminName.trim() } : {}),
        ...(adminHandle.trim() ? { adminHandle: adminHandle.trim() } : {}),
      });
      notify('Live workspace created on Comunitis.', 'success');
      onConnected?.(connection);
      onClose();
    } catch (submitError) {
      setError(liveErrorMessage(submitError));
    }
  }

  async function copyBundle(): Promise<void> {
    if (!bundle) return;
    const ok = await copyText(bundle);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      notify('Recovery bundle copied. Store it like a password.', 'success');
    } else {
      setError('Could not copy the recovery bundle. Select the text and copy it manually.');
    }
  }

  function downloadBundle(): void {
    if (!bundle || !live) return;
    const blob = new Blob([bundle], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `brawn-${live.comunitiID}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleDisconnect(): Promise<void> {
    try {
      await disconnect();
      notify('Disconnected. Back on the local preview workspace.', 'info');
      onDisconnected?.();
      onClose();
    } catch (disconnectError) {
      setError(liveErrorMessage(disconnectError));
    }
  }

  if (live) {
    return (
      <Modal
        title="Live Comunitis connection"
        subtitle="This workspace is backed by a real Comuniti. Writes are signed by your key and synchronized through subscriptions."
        onClose={onClose}
        size="lg"
        footer={
          <>
            <button
              type="button"
              className="danger-outline-button"
              onClick={() => void handleDisconnect()}
              disabled={connecting}
            >
              <Unplug size={15} /> Disconnect
            </button>
            <button type="button" className="primary-button" onClick={onClose}>
              Done
            </button>
          </>
        }
      >
        <div className="live-banner">
          <span className="live-banner__icon" aria-hidden="true">
            <RadioTower size={20} />
          </span>
          <div>
            <strong>Live on Comunitis</strong>
            <p>
              {live.createdWorkspace
                ? 'This Comuniti and its Brawn workspace were created by this client.'
                : 'You are connected with a registered member key.'}
            </p>
          </div>
          <span className="live-pill"><span aria-hidden="true" /> Live</span>
        </div>

        <dl className="identity-list connection-list">
          <div>
            <dt>Comuniti ID</dt>
            <dd><code>{live.comunitiID}</code></dd>
          </div>
          <div>
            <dt>Org root thread</dt>
            <dd><code>{live.rootId}</code></dd>
          </div>
          <div>
            <dt>Account ID</dt>
            <dd><code>{live.accountId}</code>{' '}· signing key <code>#{live.signKeyId.toString()}</code></dd>
          </div>
          <div>
            <dt>Network</dt>
            <dd>{live.network.name || 'Comunitis network'}{live.network.networkID ? ` · ${live.network.networkID}` : ''}</dd>
          </div>
          <div>
            <dt>Bootstrap peers</dt>
            <dd className="mono-wrap">{live.network.addresses.join('\n')}</dd>
          </div>
        </dl>

        {error ? <p className="form-error connection-error" role="alert">{error}</p> : null}

        <div className="callout callout--warning connection-warning">
          <ShieldAlert size={17} aria-hidden="true" />
          <div>
            <strong>Recovery bundle contains your private key</strong>
            <p>
              Brawn keeps live keys in memory only. Copy or download this bundle now if you want to reconnect
              later — anyone with it can act as this account in the Comuniti.
            </p>
          </div>
        </div>

        <div className="connection-bundle-actions">
          <button type="button" className="secondary-button" onClick={() => void copyBundle()}>
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy recovery bundle'}
          </button>
          <button type="button" className="secondary-button" onClick={downloadBundle}>
            <Download size={15} /> Download JSON
          </button>
        </div>
        <details className="bundle-preview">
          <summary>Preview bundle</summary>
          <pre>{bundle}</pre>
        </details>
      </Modal>
    );
  }

  return (
    <Modal
      title="Connect a Comunitis node"
      subtitle="Join a live workspace or create a new Comuniti. Brawn installs its Threads dependency and bootstraps the org when needed."
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="connection-form"
            className="primary-button"
            disabled={connecting || !networkJson.trim()}
          >
            <Cable size={16} />
            {connecting ? 'Connecting…' : tab === 'existing' ? 'Connect live' : 'Create live workspace'}
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="tabs connection-tabs" role="tablist" aria-label="Connection mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'existing'}
            className={`tab ${tab === 'existing' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('existing');
              setError('');
            }}
          >
            <KeyRound size={14} /> Connect existing
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            className={`tab ${tab === 'create' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('create');
              setError('');
            }}
          >
            <Server size={14} /> Create workspace
          </button>
        </div>

        <div className="field">
          <span className="field-label">
            Network credentials <span className="field-optional">JSON export</span>
          </span>
          <input
            className="file-input"
            type="file"
            accept=".json,application/json"
            aria-label="Load network credentials file"
            onChange={(event) => void loadFile(event)}
          />
          <textarea
            className="textarea network-textarea"
            rows={7}
            aria-label="Network credentials JSON"
            placeholder={EMPTY_SAMPLE}
            value={networkJson}
            onChange={(event) => {
              setNetworkJson(event.target.value);
              setError('');
            }}
            spellCheck={false}
          />
          <span className="field-help">
            Use the <strong>client</strong> block from the Comunitis network credential export. Server addresses
            and server PSKs are ignored.
          </span>
        </div>

        {tab === 'existing' ? (
          <>
            <label className="field">
              <span className="field-label">Comuniti ID</span>
              <input
                className="text-input"
                aria-label="Comuniti ID"
                value={comunitiID}
                onChange={(event) => setComunitiID(event.target.value.trim())}
                placeholder="The workspace Comuniti ID (not the network root unless it is the same)"
                spellCheck={false}
                autoComplete="off"
              />
              <span className="field-help">
                This is the Comuniti that contains the Brawn workspace. If it has no Brawn packages yet, a key
                with package-manage permission installs them and bootstraps the org.
              </span>
            </label>
            <label className="field">
              <span className="field-label">Private signing key</span>
              <textarea
                className="textarea key-textarea"
                aria-label="Private signing key"
                rows={2}
                value={privateKey}
                onChange={(event) => setPrivateKey(event.target.value)}
                placeholder="Base64 or hex — 32-byte seed or 64-byte seed+public key"
                spellCheck={false}
                autoComplete="off"
              />
              <span className="field-help">
                Must belong to an account registered in that Comuniti. The key stays in memory for this tab
                session and is never written to localStorage.
              </span>
            </label>
            <label className="field">
              <span className="field-label">
                Org root thread ID <span className="field-optional">optional</span>
              </span>
              <input
                className="text-input"
                aria-label="Org root thread ID"
                value={rootId}
                onChange={(event) => setRootId(event.target.value.trim())}
                placeholder="Only needed when the Comuniti has more than one Brawn org root"
                spellCheck={false}
              />
            </label>
          </>
        ) : (
          <>
            <div className="field-grid">
              <label className="field">
                <span className="field-label">Workspace name</span>
                <input
                  className="text-input"
                  aria-label="Workspace name"
                  value={orgName}
                  onChange={(event) => setOrgName(event.target.value)}
                  placeholder="Brawn Studio"
                  maxLength={80}
                />
              </label>
              <label className="field">
                <span className="field-label">Admin username</span>
                <input
                  className="text-input"
                  aria-label="Admin username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value.replace(/[^a-z0-9]/gi, '').toLowerCase())}
                  placeholder="admin"
                  spellCheck={false}
                />
                <span className="field-help">Letters and digits only — used for the founder account.</span>
              </label>
            </div>
            <div className="field-grid">
              <label className="field">
                <span className="field-label">
                  Your display name <span className="field-optional">optional</span>
                </span>
                <input
                  className="text-input"
                  aria-label="Your display name"
                  value={adminName}
                  onChange={(event) => setAdminName(event.target.value)}
                  placeholder="Ada Lovelace"
                  maxLength={80}
                />
              </label>
              <label className="field">
                <span className="field-label">
                  Your handle <span className="field-optional">optional</span>
                </span>
                <input
                  className="text-input"
                  aria-label="Your handle"
                  value={adminHandle}
                  onChange={(event) => setAdminHandle(event.target.value.replace(/[^a-z0-9._-]/gi, '').toLowerCase())}
                  placeholder="ada"
                  spellCheck={false}
                />
              </label>
            </div>
            <div className="callout callout--info">
              <strong>What this does</strong>
              <p>
                Generates a fresh founder key, asks the server to create a new public Comuniti, installs pinned
                Threads + Brawn packages, and bootstraps <code>#general</code> and your member profile. The server
                must allow this key to create Comunitis (local/dev nodes or an operator key).
              </p>
            </div>
          </>
        )}

        {error ? <p className="form-error" role="alert">{error}</p> : null}

        <form
          id="connection-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (tab === 'existing') void submitExisting();
            else void submitCreate();
          }}
        />
      </div>
    </Modal>
  );
}
