import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { PreferenceToggles } from '../features/academics/PreferenceToggles';
import type { LearningPreferences } from '../types';

function Harness() {
  const [value, setValue] = useState<LearningPreferences>({
    reading_notes: true, practice_assessment: true, interactive_visual: true,
  });
  return <PreferenceToggles value={value} onChange={setValue} />;
}

describe('learning preferences', () => {
  it('starts with all three enabled and never lets the last one be disabled', async () => {
    render(<Harness />);
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    await userEvent.click(boxes[0]);
    await userEvent.click(boxes[1]);
    expect(boxes[2]).toBeChecked();
    expect(boxes[2]).toBeDisabled();
    expect(screen.getByText(/at least one learning style must stay enabled/i)).toBeInTheDocument();
  });
});
