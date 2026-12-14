/** 23R Settings › Security and Your data, the Trash warning, and links and diagrams that come from outside. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { UserIdentity } from '@supabase/supabase-js';

const auth = vi.hoisted(() => ({
  getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn(), getUserIdentities: vi.fn(), linkIdentity: vi.fn(),
  unlinkIdentity: vi.fn(), updateUser: vi.fn(), reauthenticate: vi.fn(),
}));
vi.mock('../lib/supabase', () => ({
  supabaseConfigured: true, authRedirect: (p: string) => `http://localhost:5173${p}`,
  supabase: { auth, channel: vi.fn(), removeChannel: vi.fn() },
}));

import { AppProviders, createQueryClient } from '../App';
import i18n from '../i18n';
import { canDisconnect, deviceName, SecurityPage, type SecurityFacts } from '../features/settings/SecurityPage';
import { DataPage } from '../features/settings/DataPage';
import { TrashNotice } from '../features/materials/TrashNotice';
import { Markdown } from '../components/ui/Markdown';
import { innerPath, openOutside, safeUrl } from '../lib/safeUrl';

const EMAIL = 'asha@example.com';
type Call = { path: string; method: string; body: unknown };
type Answer = { status?: number; body?: unknown };
let calls: Call[] = [];

function mount(ui: ReactNode, routes: Record<string, unknown | ((c: Call) => Answer)>) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const call = { path: url.replace('/api/v1', ''), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const found = routes[`${call.method} ${call.path}`];
    const answer: Answer = typeof found === 'function' ? (found as (c: Call) => Answer)(call)
      : found === undefined ? { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Not here' } } } : { body: found };
    return new Response(answer.status === 204 ? null : JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200 });
  }));
  return render(<AppProviders client={createQueryClient()}>{ui}</AppProviders>);
}

const identity = (provider: string): UserIdentity => ({
  id: `${provider}-id`, identity_id: `${provider}-identity`, user_id: 'u1', provider, identity_data: { email: EMAIL },
  created_at: '2026-11-16T10:00:00Z', last_sign_in_at: '2026-12-14T10:00:00Z', updated_at: '2026-12-14T10:00:00Z',
});
const facts: SecurityFacts = {
  available: true, has_password: true, providers: ['google', 'email'],
  sessions: [
    { id: 's1', created_at: '2026-12-01T10:00:00Z', last_used_at: '2026-12-14T10:00:00Z', address: '203.0.113.7', current: true,
      device: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0' },
    { id: 's2', created_at: '2026-12-02T10:00:00Z', last_used_at: null, address: null, current: false, device: null },
  ],
};

beforeEach(async () => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt', user: { id: 'u1', email: EMAIL, app_metadata: {} } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  auth.signOut.mockResolvedValue({ error: null });
  auth.unlinkIdentity.mockResolvedValue({ data: {}, error: null });
  auth.linkIdentity.mockResolvedValue({ data: {}, error: null });
  auth.getUserIdentities.mockResolvedValue({ data: { identities: [identity('google'), identity('email')] }, error: null });
  await i18n.changeLanguage('en');
});

describe('Security: where you are signed in', () => {
  it('names each device, marks this one and says what is not known', async () => {
    mount(<SecurityPage />, { 'GET /users/me/security': facts });
    expect(await screen.findByText('Firefox · Windows')).toHaveTextContent('This device');
    expect(screen.getByText('Unknown device')).toBeInTheDocument();
    expect(screen.getByText(/One single device cannot be signed out on its own/)).toBeInTheDocument();
  });

  it('signs out the other devices, or everywhere after a question', async () => {
    mount(<SecurityPage />, { 'GET /users/me/security': facts });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out other devices' }));
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'others' });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    expect(auth.signOut).toHaveBeenCalledTimes(1); // nothing happens before the answer
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sign out everywhere' }));
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'global' });
  });

  it('says when the list is not available instead of showing an empty one', async () => {
    mount(<SecurityPage />, { 'GET /users/me/security': { ...facts, available: false, has_password: null, sessions: [] } });
    expect(await screen.findByText('The list is not available on this server.')).toBeInTheDocument();
  });

  it.each([
    ['Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/142.0 Mobile Safari/537.36', 'Chrome · Android'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605 Version/19.0 Safari/604.1', 'Safari · iOS'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/142.0 Safari/537.36 Edg/142.0', 'Edge · Windows'],
    ['curl/8', null], [null, null],
  ])('reads %s as %s', (agent, name) => expect(deviceName(agent)).toBe(name));
});

describe('Security: connected accounts', () => {
  it('never lets the student remove the only way in', () => {
    const google = identity('google');
    expect(canDisconnect(google, [google], true)).toBe('only_way'); // Supabase refuses the last identity too
    expect(canDisconnect(google, [google, identity('email')], false)).toBe('only_way');
    expect(canDisconnect(google, [google, identity('email')], null)).toBe('cannot_check');
    expect(canDisconnect(google, [google, identity('email')], true)).toBe('yes');
  });

  it('disconnects Google only after a question that names the other way in', async () => {
    mount(<SecurityPage />, { 'GET /users/me/security': facts });
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(`You will sign in with ${EMAIL} and your password from now on.`);
    expect(auth.unlinkIdentity).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(auth.unlinkIdentity.mock.calls[0][0]).toMatchObject({ provider: 'google' });
  });

  it('keeps the button off without a password and explains why', async () => {
    mount(<SecurityPage />, { 'GET /users/me/security': { ...facts, has_password: false } });
    expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeDisabled();
    expect(screen.getByText(/your only way to sign in/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add password' })).toBeInTheDocument();
  });

  it('connects Google to the same account', async () => {
    auth.getUserIdentities.mockResolvedValue({ data: { identities: [identity('email')] }, error: null });
    mount(<SecurityPage />, { 'GET /users/me/security': facts });
    await userEvent.click(await screen.findByRole('button', { name: 'Connect Google' }));
    expect(auth.linkIdentity).toHaveBeenCalledWith(expect.objectContaining({ provider: 'google' }));
  });
});

const off = { trash_notice_seen: false, trash_purge: false, trash_days: 30, trash_starts_at: null, chat_keep_months: null, chat_starts_at: null };
const on = { ...off, trash_notice_seen: true, trash_purge: true, trash_starts_at: '2027-01-13T10:00:00Z' };

describe('Trash: deleting after 30 days', () => {
  it('is off, and is switched on only after the warning was read', async () => {
    mount(<TrashNotice />, { 'GET /users/me/data-settings': off, 'PUT /users/me/data-settings': on });
    expect(await screen.findByText('Files stay in Trash until you delete them')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete after 30 days' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('This cannot be undone');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, delete after 30 days' }));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ trash_purge: true, trash_notice_seen: true });
    expect(await screen.findByText(/Files are deleted for good after 30 days in Trash/)).toBeInTheDocument();
  });

  it('does not ask again after "Keep them"', async () => {
    mount(<TrashNotice />, { 'GET /users/me/data-settings': off, 'PUT /users/me/data-settings': { ...off, trash_notice_seen: true } });
    await userEvent.click(await screen.findByRole('button', { name: 'Keep them' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Keep them' })).toBeNull());
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ trash_notice_seen: true });
  });
});

describe('Your data', () => {
  it('downloads the ZIP the server made', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }));
    mount(<DataPage />, { 'GET /users/me/data-settings': off, 'GET /users/me/export': { zip: true } });
    await userEvent.click(await screen.findByRole('button', { name: 'Download my data' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Your data is downloaded.')).toBeInTheDocument();
    click.mockRestore();
  });

  it('asks before unused chats are deleted, and keeps them when the answer is no', async () => {
    mount(<DataPage />, { 'GET /users/me/data-settings': off, 'PUT /users/me/data-settings': { ...off, chat_keep_months: 12, chat_starts_at: on.trash_starts_at } });
    const choice = await screen.findByLabelText('Delete chats I have not used for');
    await userEvent.selectOptions(choice, '12');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await userEvent.selectOptions(choice, '12');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete unused chats' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ chat_keep_months: 12 }));
  });

  it('deletes the account only with the typed address, then forgets this browser', async () => {
    mount(<DataPage />, { 'GET /users/me/data-settings': off, 'DELETE /users/me': () => ({ status: 204 }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('dialog');
    const final = within(dialog).getByRole('button', { name: 'Delete everything for good' });
    const box = within(dialog).getByLabelText(`Type ${EMAIL} to confirm`);
    expect(final).toBeDisabled();
    await userEvent.type(box, 'asha@example.co');
    expect(final).toBeDisabled();
    await userEvent.type(box, 'm');
    await userEvent.click(final);
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' }));
    expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ confirm_email: EMAIL });
  });

  it('asks for a fresh sign-in when the server wants one', async () => {
    mount(<DataPage />, { 'GET /users/me/data-settings': off,
      'DELETE /users/me': () => ({ status: 403, body: { error: { code: 'SIGN_IN_AGAIN', message: 'Sign out and sign in again first.' } } }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(`Type ${EMAIL} to confirm`), EMAIL);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete everything for good' }));
    expect(await within(dialog).findByText(/needs a fresh sign-in/)).toBeInTheDocument();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

describe('what comes from outside cannot run or lead astray', () => {
  it.each([
    ['https://ncert.nic.in/a.pdf', 'https://ncert.nic.in/a.pdf'], ['http://example.org/', 'http://example.org/'],
    ['javascript:alert(1)', undefined], [' JaVaScRiPt:alert(1)', undefined], ['java\nscript:alert(1)', undefined],
    ['data:text/html,<script>1</script>', undefined], ['vbscript:x', undefined], ['file:///C:/x', undefined],
    ['//evil.example', undefined], ['/relative', undefined], ['', undefined], [null, undefined],
  ])('the link %s becomes %s', (url, safe) => expect(safeUrl(url)).toBe(safe));

  it.each([
    ['/revision', '/revision'], ['/subjects?tab=files&open=m1#p', '/subjects?tab=files&open=m1#p'], ['/', '/'],
    ['//evil.example', '/'], ['/\\evil.example', '/'], ['/\t/evil.example', '/'], ['https://evil.example', '/'], ['/a\\..\\b', '/'], [null, '/'],
  ])('a stored page %j opens %s', (path, opens) => expect(innerPath(path)).toBe(opens));

  it('opens only safe addresses, without a way back into Nexora', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    openOutside('javascript:alert(1)');
    expect(open).not.toHaveBeenCalled();
    openOutside('https://en.wikipedia.org/wiki/Stack');
    expect(open).toHaveBeenCalledWith('https://en.wikipedia.org/wiki/Stack', '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  it.each([
    '<img src=x onerror="window.__pwned=1">', '<script>window.__pwned=1</script>', '[Click here](javascript:window.__pwned=1)',
    '![x](https://evil.example/track.png)', '<a href="https://evil.example">Open</a>', '**<svg onload="window.__pwned=1">**',
    '| a | b |\n|---|---|\n| <iframe src="https://evil.example"></iframe> | `<b>` |', '$<script>window.__pwned=1</script>$',
    '```html\n<script>window.__pwned=1</script>\n```', '- item\n  - <object data="https://evil.example"></object>',
  ])('an answer with %s stays plain text', (text) => {
    const { container } = render(<Markdown text={text} />);
    expect(container.querySelector('script, img, iframe, svg, object, embed, a, form, input, link, style')).toBeNull();
    expect([...container.querySelectorAll('*')].flatMap((el) => [...el.attributes]).some((a) => /^on/i.test(a.name) || /javascript:/i.test(a.value))).toBe(false);
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('every link made from outside data goes through safeUrl', () => {
    const files = import.meta.glob('../features/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const bare = Object.entries(files).flatMap(([file, code]) =>
      [...code.matchAll(/(?:href=\{|window\.open\()(?!safeUrl|`#|`tel|safe\b)([^},]*\burl\b[^},]*)/g)].map((m) => `${file}: ${m[1]}`));
    // the student's own file, opened through a five-minute link made by the server
    expect(bare).toEqual(['../features/materials/MaterialPanel.tsx: l.url']);
  });
});
