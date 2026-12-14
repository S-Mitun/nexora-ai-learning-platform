import '@testing-library/jest-dom';
import { configure } from '@testing-library/react';

// Whole pages render after lazy chunks and translations load; under a full parallel run on a busy machine the first
// render can take more than the default 1 s. Waiting longer changes no assertion — it only stops timing flakes.
configure({ asyncUtilTimeout: 5000 });

// jsdom lacks these browser APIs used by cmdk / Radix.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
// A test file that runs in Node (real SQLite and Python for the labs) has no page at all.
if (typeof Element !== 'undefined') Element.prototype.scrollIntoView ??= function scrollIntoView() {};
