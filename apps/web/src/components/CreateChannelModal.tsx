import { useState } from 'react';
import { Hash, Plus } from 'lucide-react';
import type { ThreadId } from '@brawn/core';
import { Modal } from './Modal';
import { useBrawnStore } from '../lib/store';
import { useToast } from '../lib/toast';

function normalizeChannelName(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 64);
}

export function CreateChannelModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (channelId: ThreadId) => void;
}) {
  const store = useBrawnStore();
  const { notify } = useToast();
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [purpose, setPurpose] = useState('');
  const [error, setError] = useState('');
  const validName = /^[a-z0-9][a-z0-9_-]{1,63}$/.test(name);

  async function submit(): Promise<void> {
    try {
      const id = await store.createChannel({ name, topic, purpose });
      const created = store.getState().threads[id];
      const channelName =
        created && created.contentType === 'brawn.channel.1' ? created.body.name : name;
      notify(`#${channelName} is ready.`, 'success');
      onCreated(id);
      onClose();
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : 'Could not create the channel.';
      setError(message.replace(/^brawn:\s*/, ''));
    }
  }

  return (
    <Modal
      title="Create a channel"
      subtitle="Channels are public to workspace members in this release. Give people a clear reason to gather here."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="create-channel-form" className="primary-button" disabled={!validName}>
            <Plus size={16} /> Create channel
          </button>
        </>
      }
    >
      <form
        id="create-channel-form"
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (validName) void submit();
        }}
      >
        <label className="field">
          <span className="field-label">Channel name</span>
          <span className="input-with-prefix">
            <Hash size={16} aria-hidden="true" />
            <input
              className="text-input"
              data-autofocus
              aria-label="Channel name"
              value={name}
              onChange={(event) => {
                setName(normalizeChannelName(event.target.value));
                setError('');
              }}
              placeholder="design-critique"
              aria-describedby="channel-name-help"
              autoComplete="off"
              spellCheck={false}
            />
          </span>
          <span id="channel-name-help" className="field-help">
            {name && !validName
              ? 'Use at least two lowercase letters, numbers, hyphens or underscores.'
              : `Lowercase, no spaces. ${name ? `People will see #${name}.` : 'Example: #launch-room.'}`}
          </span>
        </label>

        <label className="field">
          <span className="field-label">
            Topic <span className="field-optional">optional</span>
          </span>
          <input
            className="text-input"
            aria-label="Topic"
            value={topic}
            maxLength={250}
            onChange={(event) => setTopic(event.target.value)}
            placeholder="What belongs in this channel?"
          />
          <span className="field-help">Appears in the channel header. Up to 250 characters.</span>
        </label>

        <label className="field">
          <span className="field-label">
            Purpose <span className="field-optional">optional</span>
          </span>
          <textarea
            className="textarea"
            aria-label="Purpose"
            rows={3}
            value={purpose}
            maxLength={500}
            onChange={(event) => setPurpose(event.target.value)}
            placeholder="The shared goal, why it matters, and what “done” looks like."
          />
        </label>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="callout callout--info">
          <strong>What happens next</strong>
          <p>
            Brawn creates the channel as a thread under <code>Channels</code>, links you as its moderator, and puts the
            first message box in front of you.
          </p>
        </div>
      </form>
    </Modal>
  );
}
