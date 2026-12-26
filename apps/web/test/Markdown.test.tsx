import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown, plainTextPreview } from '../src/components/Markdown';

describe('Markdown', () => {
  it('renders inline formatting, links and mentions without raw HTML', () => {
    const { container } = render(
      <Markdown text={'Hello **team** and @maya — see `npm test` at https://example.com/docs.'} />,
    );
    expect(container.querySelector('strong')?.textContent).toBe('team');
    expect(container.querySelector('code')?.textContent).toBe('npm test');
    expect(container.querySelector('.md-mention')?.textContent).toBe('@maya');
    const link = container.querySelector('a');
    expect(link).toHaveAttribute('href', 'https://example.com/docs');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(container.textContent).toContain('.');
  });

  it('renders raw HTML as inert text', () => {
    const { container } = render(<Markdown text={'<img src=x onerror=alert(1)> **safe**'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('strong')?.textContent).toBe('safe');
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('renders fenced code, quotes and lists as blocks', () => {
    const text = ['```ts', 'const x = 1 < 2;', '```', '', '> A wise quote', '', '- one', '- two'].join('\n');
    const { container } = render(<Markdown text={text} />);
    expect(container.querySelector('pre code')?.textContent).toBe('const x = 1 < 2;');
    expect(container.querySelector('blockquote')?.textContent).toContain('A wise quote');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
  });

  it('does not create links for unsafe protocols', () => {
    const { container } = render(<Markdown text={'javascript:alert(1) and data:text/html,hi'} />);
    expect(container.querySelectorAll('a')).toHaveLength(0);
    expect(container.textContent).toContain('javascript:alert(1)');
  });

  it('creates a compact plain-text preview', () => {
    expect(plainTextPreview('**Hello**   world\n\nfrom `Brawn`', 100)).toBe('Hello world from Brawn');
    expect(plainTextPreview('x'.repeat(40), 12)).toHaveLength(12);
  });
});
