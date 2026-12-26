import { useMemo, useState } from 'react';
import { Check, MessageSquareText, Save, ThumbsUp } from 'lucide-react';
import {
  MEMBER_ACCENTS,
  collectThreadMessages,
  getChannelMessages,
  getChannels,
  type BrawnSnapshot,
  type MemberAccent,
  type MemberView,
} from '@brawn/core';
import { Avatar } from './Avatar';
import { Modal } from './Modal';
import { useBrawnStore } from '../lib/store';
import { useToast } from '../lib/toast';

export function ProfileModal({
  member,
  data,
  onClose,
}: {
  member: MemberView;
  data: BrawnSnapshot;
  onClose: () => void;
}) {
  const store = useBrawnStore();
  const { notify } = useToast();
  const editable = member.isCurrent;

  const [displayName, setDisplayName] = useState(member.displayName);
  const [handle, setHandle] = useState(member.handle);
  const [title, setTitle] = useState(member.title);
  const [pronouns, setPronouns] = useState(member.pronouns);
  const [bio, setBio] = useState(member.bio);
  const [statusText, setStatusText] = useState(member.status?.text ?? '');
  const [statusEmoji, setStatusEmoji] = useState(member.status?.emoji ?? '');
  const [accent, setAccent] = useState<MemberAccent>(member.accent);
  const [error, setError] = useState('');

  const stats = useMemo(() => {
    let messages = 0;
    let likes = 0;
    const messageIds = new Set<string>();
    for (const channel of getChannels(data)) {
      for (const root of getChannelMessages(data, channel.id)) {
        for (const message of collectThreadMessages(root)) {
          if (message.deleted || message.author.id !== member.id) continue;
          messages += 1;
          messageIds.add(message.id);
        }
      }
    }
    for (const link of data.links) {
      if (link.relation === 'like' && messageIds.has(link.to)) likes += 1;
    }
    return { messages, likes };
  }, [data, member.id]);

  async function save(): Promise<void> {
    try {
      await store.updateCurrentMember({
        displayName,
        handle,
        title,
        pronouns,
        bio,
        accent,
        status: statusText.trim()
          ? { text: statusText.trim(), ...(statusEmoji.trim() ? { emoji: statusEmoji.trim() } : {}) }
          : null,
      });
      notify('Profile saved.', 'success');
      onClose();
    } catch (saveError) {
      setError(
        (saveError instanceof Error ? saveError.message : 'Could not save your profile.').replace(/^brawn:\s*/, ''),
      );
    }
  }

  if (!editable) {
    return (
      <Modal title="Member profile" onClose={onClose} size="sm" footer={<button type="button" className="primary-button" onClick={onClose}>Done</button>}>
        <div className="profile-hero">
          <Avatar member={{ ...member, accent }} size="xl" showStatus />
          <div>
            <h3>{member.displayName}</h3>
            <p className="profile-handle">@{member.handle}{member.pronouns ? ` · ${member.pronouns}` : ''}</p>
            {member.status?.text ? (
              <span className="profile-status">
                {member.status.emoji} {member.status.text}
              </span>
            ) : null}
          </div>
        </div>
        {member.title ? <p className="profile-title">{member.title}</p> : null}
        {member.bio ? <p className="profile-bio">{member.bio}</p> : <p className="profile-bio profile-bio--empty">No bio yet.</p>}
        <div className="profile-stats">
          <div>
            <MessageSquareText size={16} aria-hidden="true" />
            <strong>{stats.messages}</strong>
            <span>{stats.messages === 1 ? 'message' : 'messages'}</span>
          </div>
          <div>
            <ThumbsUp size={16} aria-hidden="true" />
            <strong>{stats.likes}</strong>
            <span>{stats.likes === 1 ? 'like received' : 'likes received'}</span>
          </div>
        </div>
        <p className="profile-footnote">
          Profiles are member threads under <code>Members</code>. Their content is linked to messages by authorship,
          mentions and likes.
        </p>
      </Modal>
    );
  }

  return (
    <Modal
      title="Your profile"
      subtitle="This is a member thread in the workspace. Edit the parts people see."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="profile-form" className="primary-button" disabled={!displayName.trim() || !handle.trim()}>
            <Save size={15} /> Save profile
          </button>
        </>
      }
    >
      <form
        id="profile-form"
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="profile-preview">
          <Avatar member={{ ...member, displayName: displayName || member.displayName, accent, initials: initialsFor(displayName) }} size="lg" showStatus={Boolean(statusText.trim())} />
          <div>
            <strong>{displayName || 'Your name'}</strong>
            <span>
              @{handle || 'handle'}
              {statusText.trim() ? ` · ${statusEmoji} ${statusText}` : ''}
            </span>
          </div>
        </div>

        <div className="field-grid">
          <label className="field">
            <span className="field-label">Display name</span>
            <input
              className="text-input"
              data-autofocus
              aria-label="Display name"
              value={displayName}
              maxLength={80}
              onChange={(event) => {
                setDisplayName(event.target.value);
                setError('');
              }}
            />
          </label>
          <label className="field">
            <span className="field-label">Handle</span>
            <span className="input-with-prefix">
              <span aria-hidden="true">@</span>
              <input
                className="text-input"
                aria-label="Handle"
                value={handle}
                maxLength={32}
                spellCheck={false}
                onChange={(event) => {
                  setHandle(event.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''));
                  setError('');
                }}
              />
            </span>
          </label>
        </div>

        <div className="field-grid">
          <label className="field">
            <span className="field-label">Title</span>
            <input
              className="text-input"
              aria-label="Title"
              value={title}
              maxLength={120}
              placeholder="Founding engineer"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Pronouns</span>
            <input
              className="text-input"
              aria-label="Pronouns"
              value={pronouns}
              maxLength={40}
              placeholder="she/her"
              onChange={(event) => setPronouns(event.target.value)}
            />
          </label>
        </div>

        <label className="field">
          <span className="field-label">Bio</span>
          <textarea
            className="textarea"
            aria-label="Bio"
            rows={3}
            value={bio}
            maxLength={500}
            placeholder="What are you working on? What should people ask you about?"
            onChange={(event) => setBio(event.target.value)}
          />
        </label>

        <div className="field">
          <span className="field-label">Status</span>
          <div className="status-row">
            <input
              className="text-input status-emoji-input"
              value={statusEmoji}
              maxLength={4}
              aria-label="Status emoji"
              placeholder="🌿"
              onChange={(event) => setStatusEmoji(event.target.value)}
            />
            <input
              className="text-input"
              value={statusText}
              maxLength={100}
              aria-label="Status text"
              placeholder="What are you up to?"
              onChange={(event) => setStatusText(event.target.value)}
            />
          </div>
          <span className="field-help">Leave the text empty to clear your status.</span>
        </div>

        <fieldset className="field accent-field">
          <legend className="field-label">Avatar color</legend>
          <div className="accent-swatches">
            {MEMBER_ACCENTS.map((option) => (
              <button
                type="button"
                key={option}
                className={`accent-swatch avatar--${option} ${accent === option ? 'is-active' : ''}`}
                aria-label={`Use ${option} avatar color`}
                aria-pressed={accent === option}
                onClick={() => setAccent(option)}
              >
                {accent === option ? <Check size={15} /> : null}
              </button>
            ))}
          </div>
        </fieldset>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = [...parts[0]!][0] ?? '';
  const last = parts.length > 1 ? ([...parts[parts.length - 1]!][0] ?? '') : '';
  return (first + last).toUpperCase();
}
