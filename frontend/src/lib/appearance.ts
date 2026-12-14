/**
 * How the app looks (20R): text size, spacing, movement and focus outlines, for the whole app.
 *
 * The settings are root classes on <html>; `styles/appearance.css` turns them into CSS variables. They are saved with
 * the student's preferences on the server, and a copy stays in this browser so the first screen is right at once.
 * There is one light theme, so there is no dark mode here.
 */
export interface Appearance {
  text_size: 'normal' | 'large' | 'larger' | 'largest';
  density: 'comfortable' | 'compact';
  reduce_motion: boolean;
  strong_focus: boolean;
}

export const TEXT_SIZES = ['normal', 'large', 'larger', 'largest'] as const;
export const DENSITIES = ['comfortable', 'compact'] as const;
export const NORMAL_LOOK: Appearance = { text_size: 'normal', density: 'comfortable', reduce_motion: false, strong_focus: false };

const KEY = 'nexora.appearance.v1';

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;

/** Only known values: a damaged copy in the browser never breaks the page. */
export function readLook(raw: unknown): Appearance {
  const v = (raw ?? {}) as Partial<Record<keyof Appearance, unknown>>;
  return {
    text_size: pick(v.text_size, TEXT_SIZES, 'normal'),
    density: pick(v.density, DENSITIES, 'comfortable'),
    reduce_motion: v.reduce_motion === true,
    strong_focus: v.strong_focus === true,
  };
}

export function storedLook(): Appearance {
  try {
    return readLook(JSON.parse(window.localStorage.getItem(KEY) ?? '{}'));
  } catch {
    return NORMAL_LOOK;
  }
}

/** Put a look on the page now; `keep` also remembers it in this browser. */
export function applyLook(look: Appearance, keep = true): void {
  const root = document.documentElement;
  for (const size of TEXT_SIZES) root.classList.toggle(`nx-text-${size}`, size !== 'normal' && look.text_size === size);
  root.classList.toggle('nx-compact', look.density === 'compact');
  root.classList.toggle('nx-still', look.reduce_motion);
  root.classList.toggle('nx-strong-focus', look.strong_focus);
  if (!keep) return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(look));
  } catch { /* storage unavailable: the server copy is used next time */ }
}

/** The student asked for less movement, here or in their device settings. Drawings that move on their own use this. */
export function wantsLessMotion(): boolean {
  return document.documentElement.classList.contains('nx-still')
    || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
