import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KidsWelcome } from '../features/kids/KidsWelcome';
import { ageBand } from '../features/kids/profiles';

beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
});

afterEach(() => { vi.unstubAllGlobals(); });

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function fillProfile(nickname: string, age: number, avatar: string) {
  fireEvent.change(screen.getByLabelText('Nickname'), { target: { value: nickname } });
  click('Next');
  click(String(age));
  click('Next');
  click(avatar);
  click('Next');
}

it('allows corrections before saving and remembers the selected sibling', () => {
  const first = render(<KidsWelcome onExit={vi.fn()} />);
  click('Create my profile');
  expect(screen.getByText('Next')).toBeDisabled();
  fillProfile(' Luna ', 7, 'Octopus');
  expect(screen.getByText('Ocean Adventurers')).toBeInTheDocument();
  click('Back');
  expect(screen.getByLabelText('Octopus')).toHaveAttribute('aria-pressed', 'true');
  click('Back');
  click('6');
  click('Next');
  click('Next');
  expect(screen.getByText('Little Explorers')).toBeInTheDocument();
  click('Save my profile');
  click('Switch profile');
  click('Add a profile');
  fillProfile('Kai', 12, 'Shark');
  click('Save my profile');
  expect(screen.getByText(/Hi, Kai/)).toBeInTheDocument();
  click('Switch profile');
  click('Luna · Age 6');
  first.unmount();
  render(<KidsWelcome onExit={vi.fn()} />);
  expect(screen.getByText(/Hi, Luna/)).toBeInTheDocument();
  click('Switch profile');
  expect(screen.getByText('Kai · Age 12')).toBeInTheDocument();
});

it('lets children skip typing and discards an unfinished profile', () => {
  render(<KidsWelcome onExit={vi.fn()} />);
  click('Create my profile');
  click('Pick a name for me');
  expect(screen.getByText('Next')).toBeEnabled();
  click('Next');
  expect(screen.getByText('Next')).toBeDisabled();
  click('Back');
  click('Back');
  click('Create my profile');
  expect(screen.getByLabelText('Nickname')).toHaveValue('');
});

it('warns when a profile only lasts for the visit', () => {
  localStorage.setItem = () => { throw new Error('Storage full'); };
  render(<KidsWelcome onExit={vi.fn()} />);
  click('Create my profile');
  fillProfile('Sam', 4, 'Crab');
  click('Save my profile');
  expect(screen.getByRole('alert')).toHaveTextContent('only last this visit');
  expect(screen.getByText(/Hi, Sam/)).toBeInTheDocument();
});

it('groups the supported ages at the learning boundaries', () => {
  expect([4, 6, 7, 10, 11, 14].map(ageBand)).toEqual([
    'Little Explorers', 'Little Explorers',
    'Ocean Adventurers', 'Ocean Adventurers',
    'Deep Sea Researchers', 'Deep Sea Researchers',
  ]);
});
