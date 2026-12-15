import { ageBand } from './profiles';

// Each row on the board is one equal group. Gold pearls show a second quantity.
export interface Puzzle {
  question: string;
  guide: string;
  hint: string;
  explanation: string;
  answer: number;
  board: 'collect' | 'groups' | 'share' | 'ratio' | 'equation';
  rows: number;
  blue: number;
  gold: number;
}

export interface Mission {
  id: string;
  title: string;
  puzzles: Puzzle[];
}

function collect(blue: number, gold = 0): Puzzle {
  const answer = blue + gold;
  return {
    board: 'collect', rows: 1, blue, gold, answer,
    question: gold ? `${blue} + ${gold} = ?` : `Collect ${blue} pearls`,
    guide: gold ? `Tap ${blue} pearls, then ${gold} more!` : 'Tap the bubbles to fill them. Tap again to undo.',
    hint: 'Fill the glowing bubbles with me!',
    explanation: gold ? `${blue} + ${gold} = ${answer}. That’s a treasure pile!` : `${answer} shiny pearls! You counted them all!`,
  };
}

function groups(rows: number, blue: number, share: boolean): Puzzle {
  const total = rows * blue;
  return {
    board: share ? 'share' : 'groups', rows, blue, gold: 0,
    answer: share ? blue : total,
    question: share ? `${total} ÷ ${rows} = ?` : `${rows} × ${blue} = ?`,
    guide: share ? `Share ${total} pearls equally between ${rows} clams. How many each?`
      : `${rows} clams each have ${blue} pearls. How many in all?`,
    hint: share ? `Try a number in every row. Do the ${rows} rows add up to ${total}?`
      : `Count by ${blue}s, once for each row. Tap the rows to keep track.`,
    explanation: share ? `${blue} each! Check it backwards: ${rows} × ${blue} = ${total}.`
      : `${Array(rows).fill(blue).join(' + ')} = ${total}. Each row adds ${blue}!`,
  };
}

function ratio(rows: number, gold: number, blue: number): Puzzle {
  const answer = rows * blue;
  return {
    board: 'ratio', rows, gold, blue, answer,
    question: `${rows * gold} gold → ? blue`,
    guide: `My necklace needs ${gold} gold for every ${blue} blue. Keep the ratio!`,
    hint: `${rows * gold} ÷ ${gold} = ${rows} sets. Use that same multiplier for blue.`,
    explanation: `Both colours scale by ${rows}. So ${blue} × ${rows} = ${answer} blue pearls.`,
  };
}

function equation(rows: number, blue: number, gold: number): Puzzle {
  const total = rows * blue + gold;
  return {
    board: 'equation', rows, gold, blue, answer: blue,
    question: `${rows}x + ${gold} = ${total}`,
    guide: `Each clam hides x pearls. There are ${gold} loose ones too. Find x!`,
    hint: `Take away the loose pearls first. Split ${total - gold} equally among ${rows} clams.`,
    explanation: `x = (${total} − ${gold}) ÷ ${rows} = ${blue}. All clams match!`,
  };
}

export function missionsFor(age: number): Mission[] {
  switch (ageBand(age)) {
    case 'Little Explorers':
      return [
        { id: 'count', title: 'Pearl hunt', puzzles: [2, 3, 5, 4, 6].map(n => collect(n)) },
        { id: 'add', title: 'Make a treasure pile', puzzles: [
          collect(1, 1), collect(2, 1), collect(2, 3), collect(4, 2), collect(5, 3),
        ] },
      ];
    case 'Ocean Adventurers':
      return [
        { id: 'multiply', title: 'Multiply with clams', puzzles: [
          groups(2, 3, false), groups(3, 4, false), groups(4, 5, false), groups(3, 7, false), groups(5, 6, false),
        ] },
        { id: 'divide', title: 'Share the treasure', puzzles: [
          groups(2, 4, true), groups(3, 3, true), groups(4, 6, true), groups(5, 7, true), groups(6, 8, true),
        ] },
      ];
    case 'Deep Sea Researchers':
      return [
        { id: 'ratio', title: 'Reef ratios', puzzles: [
          ratio(2, 1, 2), ratio(3, 2, 3), ratio(4, 3, 2), ratio(5, 2, 5), ratio(6, 4, 3),
        ] },
        { id: 'solve', title: 'Crack the clam code', puzzles: [
          equation(2, 3, 1), equation(3, 5, 2), equation(4, 7, 5), equation(5, 4, 8), equation(6, 9, 7),
        ] },
      ];
  }
}
