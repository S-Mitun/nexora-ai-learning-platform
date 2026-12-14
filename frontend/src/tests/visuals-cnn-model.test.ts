import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCnn, type CnnModel } from '../features/visuals/engine/cnn';

/**
 * The browser's own sums against PyTorch, for the network that ml/visual_cnn/train.py installed. The weights are never
 * in git, so this runs only where they are: set VISUAL_CNN_DIR to the folder with model.json and digits.json, e.g.
 *   VISUAL_CNN_DIR=../../NexoraData/models/visual_cnn npx vitest run src/tests/visuals-cnn-model.test.ts
 */
const folder = process.env.VISUAL_CNN_DIR ?? '';
const ready = folder !== '' && existsSync(join(folder, 'model.json')) && existsSync(join(folder, 'digits.json'));

describe.skipIf(!ready)('the installed digit network', () => {
  it('gives the same shares as PyTorch for every shown digit', () => {
    const model = JSON.parse(readFileSync(join(folder, 'model.json'), 'utf-8')) as CnnModel;
    const { digits } = JSON.parse(readFileSync(join(folder, 'digits.json'), 'utf-8')) as { digits: { pixels: number[]; shares: number[] }[] };
    expect(digits.length).toBeGreaterThan(0);
    for (const d of digits) runCnn(model, d.pixels).probs.forEach((p, i) => expect(p).toBeCloseTo(d.shares[i], 4));
  });
});
