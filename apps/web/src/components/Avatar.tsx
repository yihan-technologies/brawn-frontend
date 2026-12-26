import type { MemberView } from '@brawn/core';

export function Avatar({
  member,
  size = 'md',
  showStatus = false,
  className = '',
}: {
  member: Pick<MemberView, 'displayName' | 'accent' | 'initials' | 'status'>;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showStatus?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`avatar avatar--${size} avatar--${member.accent} ${className}`}
      role="img"
      aria-label={member.displayName}
      title={member.displayName}
    >
      <span aria-hidden="true">{member.initials}</span>
      {showStatus && member.status?.text ? <span className="avatar__presence" aria-hidden="true" /> : null}
    </span>
  );
}

export function AvatarStack({
  members,
  max = 4,
  size = 'sm',
  showExtra = true,
}: {
  members: MemberView[];
  max?: number;
  size?: 'xs' | 'sm' | 'md';
  showExtra?: boolean;
}) {
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  return (
    <span className="avatar-stack" aria-label={`${members.length} member${members.length === 1 ? '' : 's'}`}>
      {shown.map((member) => (
        <Avatar key={member.id} member={member} size={size} className="avatar-stack__item" />
      ))}
      {showExtra && extra > 0 ? (
        <span className={`avatar-stack__more avatar-stack__more--${size}`}>+{extra}</span>
      ) : null}
    </span>
  );
}
