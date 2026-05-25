import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"DM Sans"', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'monospace'],
      },
      borderRadius: {
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
      },
      colors: {
        accent: 'var(--accent)',
        'accent-light': 'var(--accent-light)',
        'accent-weak': 'var(--accent-weak)',
        'accent-green': 'var(--accent-green)',
        'accent-red': 'var(--accent-red)',
        bg: 'var(--bg)',
        panel: 'var(--panel)',
        surface: 'var(--surface)',
        border: 'var(--border)',
        text: 'var(--text)',
        'muted-text': 'var(--muted-text)',
      },
      boxShadow: {
        1: 'var(--shadow-1)',
        2: 'var(--shadow-2)',
        focus: 'var(--focus)',
      },
    },
  },
} satisfies Config
