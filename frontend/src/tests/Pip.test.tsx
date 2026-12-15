import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Pip } from '../features/kids/Pip';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('cycles through nine reactions and wakes back up', () => {
  render(<Pip paused={false} />);
  const button = screen.getByRole('button', { name: 'Tap Pip' });
  const lines = new Set();
  for (let i = 0; i < 9; i++) {
    lines.add(button.textContent);
    fireEvent.click(button);
  }
  expect(lines.size).toBe(9);
  expect(button).toHaveTextContent('Hi! I’m Pip.');
});

it('resets the nap timer on taps and suspends it while paused', () => {
  vi.useFakeTimers();
  const { rerender } = render(<Pip paused={false} />);
  const button = screen.getByRole('button');
  act(() => vi.advanceTimersByTime(15000));
  fireEvent.click(button);
  act(() => vi.advanceTimersByTime(6000));
  expect(button).toHaveTextContent('That tickles!');
  rerender(<Pip paused />);
  act(() => vi.advanceTimersByTime(25000));
  expect(button).toHaveTextContent('That tickles!');
  rerender(<Pip paused={false} />);
  act(() => vi.advanceTimersByTime(20000));
  expect(button).toHaveAccessibleName('Wake Pip');
  fireEvent.click(button);
  expect(button).toHaveAccessibleName('Tap Pip');
});

it('keeps reactions manual with reduced motion', () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<Pip paused={false} />);
  act(() => vi.advanceTimersByTime(25000));
  fireEvent.click(screen.getByRole('button', { name: 'Tap Pip' }));
  expect(screen.getByText(/That tickles/)).toBeInTheDocument();
});
