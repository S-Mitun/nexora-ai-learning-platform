/** 20R Settings, Appearance: one choice changes the whole page at once, is saved with the student, and stays sane. */
import { readFileSync } from 'node:fs';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { freshStorage } from './storage';
import { ToastProvider } from '../components/ui/toast';
import { AppearancePage } from '../features/settings/AppearancePage';
import { NORMAL_LOOK, applyLook, readLook, storedLook, wantsLessMotion } from '../lib/appearance';

const root = document.documentElement;
let fail = false;
let put: unknown[] = [];

function open(appearance: unknown = NORMAL_LOOK) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      put.push(JSON.parse(String(init.body)));
      return fail ? new Response(JSON.stringify({ error: { code: 'X', message: 'no' } }), { status: 503 })
        : new Response(String(init.body), { status: 200 });
    }
    return new Response(JSON.stringify({ identity: {}, profile: { ui_language: 'en' }, active_context: null, appearance }), { status: 200 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider><AppearancePage /></ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  root.className = '';
  freshStorage();
  fail = false;
  put = [];
  await i18n.changeLanguage('en');
});

describe('appearance settings', () => {
  it('changes the page at once and saves the whole choice', async () => {
    open();
    await userEvent.click(await screen.findByRole('radio', { name: 'Larger' }));
    expect(root.classList.contains('nx-text-larger')).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: /Compact/ }));
    await userEvent.click(screen.getByRole('switch', { name: 'Less movement' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Stronger focus outline' }));
    expect([...root.classList].sort()).toEqual(['nx-compact', 'nx-still', 'nx-strong-focus', 'nx-text-larger']);
    await waitFor(() => expect(put.at(-1)).toEqual({ text_size: 'larger', density: 'compact', reduce_motion: true, strong_focus: true }));
    expect(storedLook().text_size).toBe('larger'); // the next visit starts with it
    expect(wantsLessMotion()).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Back to the normal look' }));
    expect(root.className).toBe('');
  });

  it('says so when the account could not be reached, and keeps the choice in this browser', async () => {
    fail = true;
    open();
    await userEvent.click(await screen.findByRole('radio', { name: 'Large' }));
    expect(await screen.findByText('Not saved to your account')).toBeInTheDocument();
    expect(root.classList.contains('nx-text-large')).toBe(true);
    expect(storedLook().text_size).toBe('large');
  });

  it('a damaged copy in the browser is ignored', () => {
    window.localStorage.setItem('nexora.appearance.v1', '{"text_size": "giant", "density": 5, "reduce_motion": "yes"}');
    expect(storedLook()).toEqual(NORMAL_LOOK);
    window.localStorage.setItem('nexora.appearance.v1', 'not json');
    expect(storedLook()).toEqual(NORMAL_LOOK);
    expect(readLook(null)).toEqual(NORMAL_LOOK);
    applyLook({ ...NORMAL_LOOK, text_size: 'largest' }, false);
    applyLook({ ...NORMAL_LOOK, text_size: 'large' }, false);
    expect(root.className).toBe('nx-text-large'); // one size at a time
  });

  it('there is no dark theme, and every class the settings use has a rule', () => {
    const css = readFileSync('src/styles/appearance.css', 'utf8');
    for (const name of ['nx-text-large', 'nx-text-larger', 'nx-text-largest', 'nx-compact', 'nx-still', 'nx-strong-focus']) {
      expect(css).toContain(`html.${name}`);
    }
    expect(css + readFileSync('src/styles/globals.css', 'utf8')).not.toMatch(/prefers-color-scheme|\.dark\b/);
  });
});
