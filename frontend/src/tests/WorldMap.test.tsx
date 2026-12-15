import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { KidsWelcome } from '../features/kids/KidsWelcome';
import { WorldMap } from '../features/kids/WorldMap';

const stops = ['Number Reef', 'Story Lagoon', 'Discovery Depths', 'Memory Cove', 'Pip’s Home'];

afterEach(() => { vi.unstubAllGlobals(); });

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('lets a guest explore freely and return to the welcome screen with motion paused', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const exit = vi.fn();
  render(<KidsWelcome onExit={exit} />);
  click('Pause animations');
  click('Explore map');
  expect(screen.getByRole('main')).toHaveAttribute('data-paused', 'true');
  click('Memory Cove');
  click('Memory Cove');
  expect(screen.getByRole('status')).toHaveTextContent('1 / 5');
  expect(screen.getByRole('status')).toHaveTextContent('A pearl!');
  click('Back');
  expect(screen.getByText('Explore map')).toBeInTheDocument();
  expect(exit).not.toHaveBeenCalled();
});

it('guides younger children with visual clues and counts only correct finds', () => {
  render(<WorldMap profile={{ id: '1', nickname: 'Kai', age: 5, avatar: 'Crab' }} />);
  const guide = screen.getByRole('status');
  expect(guide).toHaveTextContent('Hi, Kai!');
  click('Follow Pip');
  expect(guide).toHaveTextContent('Find the rainbow beads!');
  click('Story Lagoon');
  expect(guide).toHaveTextContent('0 / 5');
  expect(guide).toHaveTextContent('That’s Story Lagoon');
  expect(screen.getByRole('button', { name: 'Number Reef' })).toHaveAttribute('data-hint', 'true');
  stops.forEach((stop, index) => {
    click(stop);
    expect(guide).toHaveTextContent(`${index + 1} / 5`);
    if (index < stops.length - 1) click('Next clue');
  });
  expect(guide).toHaveTextContent('Reef explored!');
  click('Play again');
  expect(guide).toHaveTextContent('0 / 5');
  expect(guide).toHaveTextContent('Find the rainbow beads!');
});

it('offers riddles to older children and lets them switch back to free swim', () => {
  render(<WorldMap profile={{ id: '2', nickname: 'Sky', age: 11, avatar: 'Shark' }} />);
  click('Follow Pip');
  expect(screen.getByRole('status')).toHaveTextContent('I have rows of beads');
  click('Free swim');
  click('Pip’s Home');
  expect(screen.getByRole('status')).toHaveTextContent('My little shell house!');
});
