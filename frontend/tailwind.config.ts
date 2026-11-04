import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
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
          primary: {
            DEFAULT: 'var(--nexora-primary)',
            hover: 'var(--nexora-primary-hover)',
          },
          focus: 'var(--nexora-focus)',
          text: {
            main: 'var(--nexora-text-main)',
            secondary: 'var(--nexora-text-secondary)',
          },
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
} satisfies Config;

