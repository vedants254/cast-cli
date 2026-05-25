// CSS custom property maps — consumed by index.css [data-theme] selectors.
// Kept here as a reference for any runtime use (e.g. chart colours).

export const lightVars = {
  '--bg': '#FAFBFC',
  '--panel': '#F3F4F6',
  '--surface': '#FFFFFF',
  '--text': '#0F172A',
  '--muted-text': '#64748B',
  '--accent': '#0D9488',
  '--accent-light': '#14B8A6',
  '--accent-weak': 'rgba(13, 148, 136, 0.08)',
  '--accent-green': '#059669',
  '--accent-red': '#DC2626',
} as const;

export const darkVars = {
  '--bg': '#0C0E12',
  '--panel': '#12151A',
  '--surface': '#171B22',
  '--text': '#E2E8F0',
  '--muted-text': '#94A3B8',
  '--accent': '#14B8A6',
  '--accent-light': '#2DD4BF',
  '--accent-weak': 'rgba(20, 184, 166, 0.1)',
  '--accent-green': '#10B981',
  '--accent-red': '#F87171',
} as const;

export type ThemeMode = 'light' | 'dark';
