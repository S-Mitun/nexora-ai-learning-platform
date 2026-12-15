import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KidsWelcome } from '../features/kids/KidsWelcome';
import { NumberReef } from '../features/kids/NumberReef';
import { missionsFor } from '../features/kids/maths';
import type { Profile } from '../features/kids/profiles';

const profile: Profile = { id: 'a', nickname: 'Luna', age: 7, avatar: 'Turtle' };

beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
});

afterEach(() => { vi.unstubAllGlobals(); });

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function enter(value: number) {
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: String(value) } });
  click('Check');
}

it('lets a guest solve a counting puzzle and return to the same hunt', () => {
  render(<KidsWelcome onExit={vi.fn()} />);
  click('Explore map');
  click('Follow Pip');
  click('Number Reef');
  click('Play maths');
  click('Ages 4–6');
  click(/Pearl hunt/);
  click('Pearl 4');
  click('Check');
  expect(screen.getByRole('status')).toHaveTextContent('Add 1 pearl');
  click('Hint');
  expect(screen.getByLabelText('Pearl 1')).toHaveAttribute('data-highlight', 'true');
  click('Pearl 7');
  expect(screen.getByRole('status')).toHaveTextContent('Tap Check');
  click('Check');
  expect(screen.getByRole('status')).toHaveTextContent('2 shiny pearls');
  click('Next puzzle');
  expect(screen.getByText('Collect 3 pearls')).toBeInTheDocument();
  click('Back');
  expect(screen.getByRole('status')).toHaveTextContent('1 / 5');
  click('Next clue');
  expect(screen.getByRole('status')).toHaveTextContent('open book');
});

it('keeps completed puzzles separate for siblings and resumes the right round', () => {
  const ui = (child: Profile) => <NumberReef profile={child} onReturn={vi.fn()} />;
  const first = render(ui(profile));
  click(/Multiply with clams/);
  click(/Row 1/);
  expect(screen.getByText('1 × 3 = 3 blue pearls')).toBeInTheDocument();
  enter(6);
  first.unmount();
  const second = render(ui({ ...profile, id: 'b' }));
  expect(screen.getByRole('button', { name: /Multiply with clams/ })).toHaveTextContent('Start');
  second.unmount();
  render(ui(profile));
  click(/Multiply with clams/);
  expect(screen.getByText('3 × 4 = ?')).toBeInTheDocument();
});

it('shows the result of an incorrect equation and explains the inverse operations', () => {
  render(<NumberReef profile={{ ...profile, age: 14 }} onReturn={vi.fn()} />);
  click(/Crack the clam code/);
  click('Add one');
  click('Check');
  expect(screen.getByRole('status')).toHaveTextContent('3 in all');
  click('Hint');
  expect(screen.getByRole('status')).toHaveTextContent('Split 6 equally');
  enter(3);
  expect(screen.getByRole('status')).toHaveTextContent('x = (7 − 1) ÷ 2 = 3');
});

it('finishes and replays a mission even when storage is unavailable', () => {
  localStorage.setItem = () => { throw new Error('Storage blocked'); };
  render(<NumberReef profile={{ ...profile, age: 10 }} onReturn={vi.fn()} />);
  click(/Share the treasure/);
  for (const answer of [4, 3, 6, 7, 8]) {
    enter(answer);
    click(/Next puzzle|Finish/);
  }
  expect(screen.getByRole('alert')).toHaveTextContent('until you leave');
  expect(screen.getByText('All five solved!')).toBeInTheDocument();
  click('More missions');
  click(/Share the treasure Replay/);
  expect(screen.getByText('8 ÷ 2 = ?')).toBeInTheDocument();
});

it.each([4, 6, 7, 10, 11, 14])('offers ten solvable puzzles for age %i', age => {
  const puzzles = missionsFor(age).flatMap(mission => mission.puzzles);
  expect(puzzles).toHaveLength(10);
  for (const puzzle of puzzles) {
    const { board, rows, blue, gold, answer } = puzzle;
    expect(answer).toBeGreaterThan(0);
    if (board === 'collect') {
      expect(answer).toBeLessThanOrEqual(10);
      expect(answer).toBe(blue + gold);
    } else if (board === 'groups' || board === 'ratio') {
      expect(answer).toBe(rows * blue);
    } else {
      expect(answer).toBeLessThanOrEqual(10);
      const total = board === 'equation' ? puzzle.question.split(' = ')[1] : puzzle.question.split(' ')[0];
      expect(rows * answer + gold).toBe(Number(total));
    }
  }
});
