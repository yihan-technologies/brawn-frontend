import { useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  DoorOpen,
  Hash,
  LogIn,
  Save,
  Shield,
  UserPlus,
} from 'lucide-react';
import type {
  BrawnSnapshot,
  ChannelView,
  LinkRecord,
  MemberView,
  NotifyLevel,
} from '@brawn/core';
import { Avatar } from './Avatar';
import { Modal } from './Modal';
import { useBrawnStore } from '../lib/store';
import { useToast } from '../lib/toast';

const NOTIFY_OPTIONS: Array<{ value: NotifyLevel; label: string; hint: string; icon: typeof Bell }> = [
  { value: 'all', label: 'All messages', hint: 'Notify me about every new message', icon: Bell },
  { value: 'mentions', label: 'Mentions only', hint: 'Notify me when someone mentions me', icon: UserPlus },
  { value: 'muted', label: 'Muted', hint: 'No notifications from this channel', icon: BellOff },
];

export function ChannelDetailsModal({
  data,
  channel,
  members,
  onClose,
}: {
  data: BrawnSnapshot;
  channel: ChannelView;
  members: MemberView[];
  onClose: () => void;
}) {
  const store = useBrawnStore();
  const { notify } = useToast();
  const [name, setName] = useState(channel.name);
  const [topic, setTopic] = useState(channel.topic);
  const [purpose, setPurpose] = useState(channel.purpose);
  const [error, setError] = useState('');

  const memberLinks = data.links
    .filter((link): link is LinkRecord => link.relation === 'channelMember' && link.to === channel.id)
    .map((link) => ({
      link,
      member: members.find((member) => member.id === link.from),
    }))
    .filter((row): row is { link: LinkRecord; member: MemberView } => Boolean(row.member))
    .sort((a, b) => {
      const roleA = a.link.fields?.role === 'moderator' ? 0 : 1;
      const roleB = b.link.fields?.role === 'moderator' ? 0 : 1;
      return roleA - roleB || a.member.displayName.localeCompare(b.member.displayName);
    });

  async function setNotify(value: NotifyLevel): Promise<void> {
    try {
      await store.setChannelNotification(channel.id, value);
      notify(`#${channel.name} notifications set to ${value}.`, 'success');
    } catch (changeError) {
      notify(changeError instanceof Error ? changeError.message : 'Could not update notifications.', 'error');
    }
  }

  async function join(): Promise<void> {
    try {
      await store.joinChannel(channel.id);
      notify(`You joined #${channel.name}.`, 'success');
    } catch (joinError) {
      notify(joinError instanceof Error ? joinError.message : 'Could not join this channel.', 'error');
    }
  }

  async function leave(): Promise<void> {
    try {
      await store.leaveChannel(channel.id);
      notify(`You left #${channel.name}.`, 'info');
      onClose();
    } catch (leaveError) {
      notify(leaveError instanceof Error ? leaveError.message : 'Could not leave this channel.', 'error');
    }
  }

  async function saveSettings(): Promise<void> {
    try {
      await store.updateChannel(channel.id, { name, topic, purpose });
      setError('');
      notify('Channel details saved.', 'success');
    } catch (saveError) {
      setError(
        (saveError instanceof Error ? saveError.message : 'Could not update the channel.').replace(/^brawn:\s*/, ''),
      );
    }
  }

  const isModerator = channel.role === 'moderator';

  return (
    <Modal
      title="Channel details"
      onClose={onClose}
      size="lg"
      footer={
        <button type="button" className="primary-button" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="channel-details-hero">
        <span className="channel-details-hero__icon" aria-hidden="true">
          <Hash size={24} />
        </span>
        <div>
          <h3>#{channel.name}</h3>
          <p>{channel.topic || 'No topic set.'}</p>
          <div className="channel-details-hero__meta">
            <span>{channel.memberCount} members</span>
            <span aria-hidden="true">·</span>
            <span>Public to workspace members</span>
            {isModerator ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="pill pill--soft"><Shield size={11} /> You moderate</span>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="channel-details-grid">
        <div className="channel-details-main">
          {channel.purpose ? (
            <section className="details-section">
              <h4>Purpose</h4>
              <p>{channel.purpose}</p>
            </section>
          ) : null}

          <section className="details-section">
            <h4>Notifications</h4>
            {channel.joined ? (
              <>
                <div className="notify-options" role="group" aria-label="Channel notification setting">
                  {NOTIFY_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const active = channel.notify === option.value;
                    return (
                      <button
                        type="button"
                        key={option.value}
                        className={`notify-option ${active ? 'is-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => void setNotify(option.value)}
                      >
                        <Icon size={16} />
                        <span>
                          <strong>{option.label}</strong>
                          <small>{option.hint}</small>
                        </span>
                        {active ? <Check size={15} className="notify-option__check" /> : null}
                      </button>
                    );
                  })}
                </div>
                <p className="field-help">
                  This preference is a field on your membership link, so it travels with your member thread to future clients.
                </p>
              </>
            ) : (
              <p className="details-muted">Join this channel to choose how it notifies you.</p>
            )}
          </section>

          {isModerator ? (
            <section className="details-section">
              <h4>Edit channel</h4>
              <form
                className="form-stack form-stack--compact"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveSettings();
                }}
              >
                <label className="field">
                  <span className="field-label">Name</span>
                  <span className="input-with-prefix">
                    <Hash size={15} aria-hidden="true" />
                    <input
                      className="text-input"
                      value={name}
                      onChange={(event) =>
                        setName(
                          event.target.value
                            .toLowerCase()
                            .replace(/\s+/g, '-')
                            .replace(/[^a-z0-9_-]/g, '')
                            .replace(/-{2,}/g, '-')
                            .slice(0, 64),
                        )
                      }
                      maxLength={64}
                    />
                  </span>
                </label>
                <label className="field">
                  <span className="field-label">Topic</span>
                  <input
                    className="text-input"
                    value={topic}
                    maxLength={250}
                    onChange={(event) => setTopic(event.target.value)}
                    placeholder="What is this channel about right now?"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Purpose</span>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={purpose}
                    maxLength={500}
                    onChange={(event) => setPurpose(event.target.value)}
                  />
                </label>
                {error ? <p className="form-error" role="alert">{error}</p> : null}
                <div>
                  <button
                    type="submit"
                    className="secondary-button secondary-button--small"
                    disabled={
                      !name.trim() ||
                      (name === channel.name && topic === channel.topic && purpose === channel.purpose)
                    }
                  >
                    <Save size={14} /> Save changes
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          <section className="details-section">
            {channel.joined ? (
              <>
                <h4>Membership</h4>
                <p className="details-muted">
                  Leaving keeps your messages and threads in place. You can rejoin this public channel at any time.
                </p>
                <button type="button" className="danger-outline-button" onClick={() => void leave()}>
                  <DoorOpen size={15} /> Leave channel
                </button>
              </>
            ) : (
              <button type="button" className="primary-button" onClick={() => void join()}>
                <LogIn size={15} /> Join channel
              </button>
            )}
          </section>
        </div>

        <aside className="channel-details-members">
          <h4>Members <span className="tab__count">{memberLinks.length}</span></h4>
          <div className="member-list">
            {memberLinks.map(({ member, link }) => (
              <div className="member-row" key={member.id}>
                <Avatar member={member} size="sm" showStatus />
                <div className="member-row__text">
                  <strong>
                    {member.displayName}
                    {member.isCurrent ? <span className="pill pill--soft">You</span> : null}
                  </strong>
                  <small>@{member.handle}</small>
                </div>
                {link.fields?.role === 'moderator' ? (
                  <span className="pill pill--soft" title="Channel moderator">Mod</span>
                ) : null}
              </div>
            ))}
            {memberLinks.length === 0 ? <p className="details-muted">No members yet.</p> : null}
          </div>
        </aside>
      </div>
    </Modal>
  );
}
