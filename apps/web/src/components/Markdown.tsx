import { Fragment, type ReactNode } from 'react';

const INLINE_PATTERN =
  /`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s<]+|(?:^|[\s(])@[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)*/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]]+$/;

function renderInline(text: string, keyPrefix: string, interactive: boolean): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let matchIndex = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const raw = match[0];
    const start = match.index ?? 0;
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start));
    const key = `${keyPrefix}-i${matchIndex++}`;

    if (raw.startsWith('`') && raw.endsWith('`')) {
      nodes.push(
        <code className="md-code-inline" key={key}>
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      nodes.push(<strong key={key}>{renderInline(raw.slice(2, -2), key, interactive)}</strong>);
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      nodes.push(<em key={key}>{renderInline(raw.slice(1, -1), key, interactive)}</em>);
    } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
      const trailing = raw.match(TRAILING_PUNCTUATION)?.[0] ?? '';
      const href = trailing ? raw.slice(0, -trailing.length) : raw;
      if (interactive) {
        nodes.push(
          <a className="md-link" href={href} key={key} target="_blank" rel="noreferrer noopener">
            {href.replace(/^https?:\/\//, '')}
          </a>,
        );
      } else {
        nodes.push(href);
      }
      if (trailing) nodes.push(trailing);
    } else {
      const at = raw.indexOf('@');
      const prefix = raw.slice(0, at);
      const handle = raw.slice(at);
      if (prefix) nodes.push(prefix);
      nodes.push(
        <span className="md-mention" key={key}>
          {handle}
        </span>,
      );
    }
    lastIndex = start + raw.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function isBlockStart(line: string): boolean {
  return (
    /^```/.test(line) ||
    /^#{1,3}\s+/.test(line) ||
    /^>\s?/.test(line) ||
    /^[-*]\s+/.test(line) ||
    /^\d+\.\s+/.test(line)
  );
}

/**
 * Small, safe Markdown renderer for Brawn messages. It never injects HTML:
 * everything becomes React text or a fixed set of elements. Links are limited
 * to http(s).
 */
export function Markdown({
  text,
  interactive = true,
  className = '',
}: {
  text: string;
  /** When false, render plain text-like nodes without live external links. */
  interactive?: boolean;
  className?: string;
}) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    if (/^```/.test(line)) {
      const language = line.slice(3).trim();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i] ?? '')) {
        code.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre className="md-code" key={`b${blockKey++}`} data-language={language || undefined}>
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      blocks.push(
        <p className={`md-h md-h--${heading[1]!.length}`} key={`b${blockKey++}`}>
          {renderInline(heading[2] ?? '', `h${blockKey}`, interactive)}
        </p>,
      );
      i += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? '')) {
        quote.push((lines[i] ?? '').replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote className="md-quote" key={`b${blockKey++}`}>
          {quote.map((quoteLine, index) => (
            <Fragment key={index}>
              {index > 0 ? <br /> : null}
              {renderInline(quoteLine, `q${blockKey}-${index}`, interactive)}
            </Fragment>
          ))}
        </blockquote>,
      );
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul className="md-list" key={`b${blockKey++}`}>
          {items.map((item, index) => (
            <li key={index}>{renderInline(item, `ul${blockKey}-${index}`, interactive)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol className="md-list md-list--ordered" key={`b${blockKey++}`}>
          {items.map((item, index) => (
            <li key={index}>{renderInline(item, `ol${blockKey}-${index}`, interactive)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !isBlockStart(lines[i] ?? '')) {
      paragraph.push(lines[i] ?? '');
      i += 1;
    }
    if (paragraph.length === 0) {
      paragraph.push(lines[i] ?? '');
      i += 1;
    }
    blocks.push(
      <p className="md-p" key={`b${blockKey++}`}>
        {paragraph.map((paragraphLine, index) => (
          <Fragment key={index}>
            {index > 0 ? <br /> : null}
            {renderInline(paragraphLine, `p${blockKey}-${index}`, interactive)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className={`markdown ${className}`}>{blocks}</div>;
}

export function plainTextPreview(text: string, maxLength = 140): string {
  const flat = text
    .replace(/```[\s\S]*?```/g, ' code ')
    .replace(/[*_`>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > maxLength ? `${flat.slice(0, maxLength - 1)}…` : flat;
}
