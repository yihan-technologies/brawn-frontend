import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DemoBrawnStore,
  getUnreadNotificationCount,
  seedIds,
} from '@brawn/core';
import { App } from '../src/App';
import { BrawnProvider } from '../src/lib/store';
import { ToastProvider } from '../src/lib/toast';

const NOW = Date.parse('2026-12-22T12:00:00.000Z');

function makeStore(): DemoBrawnStore {
  let n = 0;
  return new DemoBrawnStore({
    now: () => NOW + n++ * 1000,
    idFactory: (prefix) => `${prefix}_${++n}`,
  });
}

function renderApp(hash: string, store = makeStore()) {
  window.location.hash = hash;
  return {
    store,
    ...render(
      <ToastProvider>
        <BrawnProvider store={store}>
          <App />
        </BrawnProvider>
      </ToastProvider>,
    ),
  };
}

beforeEach(() => {
  window.location.hash = '';
});

afterEach(() => {
  window.location.hash = '';
});

describe('Brawn web app', () => {
  it('opens the seeded channel timeline with threads, likes and read state', async () => {
    renderApp('#/channel/t_c_design');
    expect(await screen.findByRole('heading', { level: 1, name: 'design-critique' })).toBeInTheDocument();
    expect(screen.getByText(/first pass of the/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /4 replies/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3 likes/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Message #design-critique')).toBeInTheDocument();
    expect(screen.getByText(/Work in progress, honest feedback/)).toBeInTheDocument();
  });

  it('sends a message with a mention picker, opens its thread and posts a reply', async () => {
    const user = userEvent.setup();
    const { store } = renderApp('#/channel/t_c_design');
    const composer = await screen.findByLabelText('Message #design-critique');
    await user.type(composer, 'Hi @ma');
    const mentionList = await screen.findByRole('listbox', { name: 'Mention a member' });
    expect(within(mentionList).getByRole('option', { name: /Maya Chen/ })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(composer).toHaveValue('Hi @maya ');
    await user.type(composer, 'could you take a look?');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    const sent = await screen.findByText(
      (_content, element) =>
        element !== null &&
        element.classList.contains('md-p') &&
        element.textContent === 'Hi @maya could you take a look?',
    );
    expect(sent).toBeInTheDocument();
    expect(
      store
        .getState()
        .links.some(
          (link) =>
            link.relation === 'mention' &&
            link.from !== seedIds.design &&
            link.to === seedIds.maya,
        ),
    ).toBe(true);

    const article = sent.closest('article');
    expect(article).not.toBeNull();
    await user.click(within(article!).getByRole('button', { name: 'Reply in thread' }));
    expect(await screen.findByRole('heading', { name: 'Thread' })).toBeInTheDocument();
    const pane = screen.getByRole('complementary', { name: 'Thread' });
    const replyComposer = within(pane).getByLabelText('Reply in thread…');
    await user.type(replyComposer, 'A nested-first reply from the test.');
    await user.click(within(pane).getByRole('button', { name: 'Send message' }));
    expect(await within(pane).findByText('A nested-first reply from the test.')).toBeInTheDocument();
  });

  it('opens Activity, reads a notification and navigates to its thread', async () => {
    const user = userEvent.setup();
    const { store } = renderApp('#/activity');
    expect(await screen.findByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);

    await user.click(screen.getAllByRole('button', { name: /Open notification/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Thread' })).toBeInTheDocument();
    expect(getUnreadNotificationCount(store.getState())).toBe(2);
    // The clicked notification's channel should now be active.
    expect(screen.getByRole('heading', { level: 1, name: 'design-critique' })).toBeInTheDocument();
  });

  it('marks all notifications read and filters unread ones', async () => {
    const user = userEvent.setup();
    const { store } = renderApp('#/activity');
    await screen.findByRole('heading', { name: 'Activity' });
    await user.click(screen.getByRole('button', { name: /Mark all read/ }));
    await waitFor(() => expect(getUnreadNotificationCount(store.getState())).toBe(0));
    await user.click(screen.getByRole('tab', { name: /^Unread/ }));
    expect(await screen.findByText('Inbox zero')).toBeInTheDocument();
  });

  it('filters channels in the command palette and jumps to a channel', async () => {
    const user = userEvent.setup();
    renderApp('#/channel/t_c_design');
    await screen.findByRole('heading', { level: 1, name: 'design-critique' });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Search Brawn' });
    const input = within(dialog).getByRole('textbox');
    await user.type(input, 'launch');
    const result = await within(dialog).findByRole('option', { name: /^#launch-room/ });
    await user.click(result);
    expect(await screen.findByRole('heading', { level: 1, name: 'launch-room' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Search Brawn' })).not.toBeInTheDocument();
  });

  it('creates a channel from the UI and opens it', async () => {
    const user = userEvent.setup();
    renderApp('#/home');
    expect(await screen.findByRole('heading', { name: /Here’s what moved/ })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /Create a channel/ })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Create a channel' });
    await user.type(within(dialog).getByLabelText('Channel name'), 'Research Notes');
    expect(within(dialog).getByLabelText('Channel name')).toHaveValue('research-notes');
    await user.click(within(dialog).getByRole('button', { name: /Create channel/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'research-notes' })).toBeInTheDocument();
    expect(screen.getByText('Welcome to #research-notes')).toBeInTheDocument();
    expect(screen.getByLabelText('Message #research-notes')).toBeInTheDocument();
  });

  it('previews and joins a public channel', async () => {
    const user = userEvent.setup();
    const { store } = renderApp('#/channel/t_c_random');
    expect(await screen.findByRole('heading', { level: 1, name: 'random' })).toBeInTheDocument();
    expect(screen.getByText('You’re previewing a public channel')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message #random')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Join channel/ }));
    expect(await screen.findByLabelText('Message #random')).toBeInTheDocument();
    const joined = store.getState().links.some(
      (link) => link.relation === 'channelMember' && link.to === seedIds.random && link.from === seedIds.ada,
    );
    expect(joined).toBe(true);
  });

  it('opens the live connection dialog and switches between connect and create modes', async () => {
    const user = userEvent.setup();
    renderApp('#/home');
    await screen.findByRole('heading', { name: /Here’s what moved/ });
    await user.click(screen.getByRole('button', { name: /Connect live Comunitis/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Connect a Comunitis node' });
    expect(within(dialog).getByLabelText('Network credentials JSON')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Comuniti ID')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Private signing key')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('tab', { name: /Create workspace/ }));
    expect(within(dialog).getByLabelText('Workspace name')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Admin username')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Private signing key')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Connect a Comunitis node' })).not.toBeInTheDocument();
  });

  it('toggles the theme and persists it on the document', async () => {
    const user = userEvent.setup();
    renderApp('#/channel/t_c_design');
    await screen.findByRole('heading', { level: 1, name: 'design-critique' });
    const toggle = screen.getAllByRole('button', { name: /Switch to (dark|light) theme/ })[0]!;
    const before = document.documentElement.dataset.theme;
    await user.click(toggle);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).not.toBe(before);
    });
  });
});
