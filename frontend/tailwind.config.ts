import type { Config } from 'tailwindcss';
import defaults from 'tailwindcss/defaultTheme';

/** Spacing that follows Settings, Appearance (20R): compact makes it three quarters. Sizes (w-, h-) stay as they are. */
const follow = Object.fromEntries(Object.entries(defaults.spacing as Record<string, string>).map(([k, v]) =>
  [k, v.endsWith('rem') ? `calc(${v} * var(--nexora-space, 1))` : v]));

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      padding: follow,
      gap: follow,
      space: follow,
      margin: follow,
      colors: {
        nexora: {
          bg: 'var(--nexora-bg-app)',
          surface: {
            main: 'var(--nexora-surface-main)',
            secondary: 'var(--nexora-surface-secondary)',
            highlight: 'var(--nexora-surface-highlight)',
            subtle: 'var(--nexora-surface-subtle)',
          },
          border: 'var(--nexora-border)',
          primary: { DEFAULT: 'var(--nexora-primary)', hover: 'var(--nexora-primary-hover)' },
          focus: 'var(--nexora-focus)',
          text: { main: 'var(--nexora-text-main)', secondary: 'var(--nexora-text-secondary)' },
          success: { DEFAULT: 'var(--nexora-success)', bg: 'var(--nexora-success-bg)' },
          warning: { DEFAULT: 'var(--nexora-warning)', bg: 'var(--nexora-warning-bg)' },
          danger: { DEFAULT: 'var(--nexora-danger)', bg: 'var(--nexora-danger-bg)' },
        },
      },
      borderRadius: { nexora: 'var(--nexora-radius)' },
      fontFamily: {
        sans: ['Inter', '"Noto Sans Tamil"', '"Noto Sans Telugu"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-in': { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(0)' } },
        'toast-in': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'slide-in': 'slide-in 200ms ease-out',
        'toast-in': 'toast-in 180ms ease-out',
      },
    },
  },
  plugins: [],
} satisfies Config;
