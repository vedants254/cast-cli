import { createTheme, type ThemeOptions } from '@mui/material/styles';

const sharedTypography: ThemeOptions['typography'] = {
  fontFamily: '"DM Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontSize: 15,
  button: {
    fontFamily: '"DM Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    textTransform: 'none' as const,
    fontWeight: 600,
  },
};

const sharedComponents: ThemeOptions['components'] = {
  MuiButton: {
    styleOverrides: {
      root: {
        borderRadius: '8px',
        fontWeight: 600,
        boxShadow: 'none',
        transition: 'background 0.15s ease, box-shadow 0.15s ease',
        '&:hover': { boxShadow: 'none' },
      },
    },
  },
  MuiPaper: {
    styleOverrides: {
      root: { backgroundImage: 'none' },
    },
  },
};

const sharedShape: ThemeOptions['shape'] = { borderRadius: 10 };

const lightVars = {
  '--bg': '#FAFBFC',
  '--panel': '#F3F4F6',
  '--surface': '#FFFFFF',
  '--text': '#0F172A',
  '--muted-text': '#64748B',
  '--accent': '#0D9488',
  '--accent-light': '#14B8A6',
  '--accent-weak': 'rgba(13, 148, 136, 0.08)',
  '--accent-yellow': '#0D9488',
  '--accent-yellow-weak': 'rgba(13, 148, 136, 0.08)',
  '--accent-green': '#059669',
  '--accent-red': '#DC2626',
  '--shadow-1': '0 1px 3px rgba(0,0,0,0.06)',
  '--shadow-2': '0 4px 14px rgba(0,0,0,0.07)',
  '--radius-lg': '16px',
  '--radius-md': '10px',
  '--focus': '0 0 0 3px rgba(13, 148, 136, 0.12)',
  '--border': 'rgba(0,0,0,0.07)',
  '--border-hover': 'rgba(0,0,0,0.14)',
  '--code-bg': '#F8F9FA',
  '--tool-bg': '#F8F9FA',
  '--tool-border': 'rgba(0,0,0,0.07)',
  '--hover-bg': 'rgba(0,0,0,0.03)',
  '--composer-bg': '#FFFFFF',
  '--msg-gradient': 'linear-gradient(180deg, rgba(0,0,0,0.01), transparent)',
  '--body-gradient': '#FAFBFC',
  '--scrollbar-thumb': '#CBD5E1',
  '--success-icon': '#059669',
  '--error-icon': '#DC2626',
  '--clickable-text': '#0F172A',
  '--clickable-underline': 'rgba(0,0,0,0.2)',
  '--code-panel-bg': '#F8F9FA',
  '--tab-active-bg': 'rgba(0,0,0,0.05)',
  '--tab-active-border': 'rgba(0,0,0,0.08)',
  '--tab-hover-bg': 'rgba(0,0,0,0.03)',
  '--tab-close-hover': 'rgba(0,0,0,0.06)',
  '--plan-bg': '#F8F9FA',
} as const;

const darkVars = {
  '--bg': '#0C0E12',
  '--panel': '#12151A',
  '--surface': '#171B22',
  '--text': '#E2E8F0',
  '--muted-text': '#94A3B8',
  '--accent': '#14B8A6',
  '--accent-light': '#2DD4BF',
  '--accent-weak': 'rgba(20, 184, 166, 0.1)',
  '--accent-yellow': '#14B8A6',
  '--accent-yellow-weak': 'rgba(20, 184, 166, 0.1)',
  '--accent-green': '#10B981',
  '--accent-red': '#F87171',
  '--shadow-1': '0 2px 8px rgba(0,0,0,0.4)',
  '--shadow-2': '0 8px 24px rgba(0,0,0,0.5)',
  '--radius-lg': '16px',
  '--radius-md': '10px',
  '--focus': '0 0 0 3px rgba(20, 184, 166, 0.15)',
  '--border': 'rgba(255,255,255,0.06)',
  '--border-hover': 'rgba(255,255,255,0.12)',
  '--code-bg': 'rgba(0,0,0,0.3)',
  '--tool-bg': 'rgba(0,0,0,0.2)',
  '--tool-border': 'rgba(255,255,255,0.06)',
  '--hover-bg': 'rgba(255,255,255,0.04)',
  '--composer-bg': '#171B22',
  '--msg-gradient': 'linear-gradient(180deg, rgba(255,255,255,0.01), transparent)',
  '--body-gradient': '#0C0E12',
  '--scrollbar-thumb': '#334155',
  '--success-icon': '#10B981',
  '--error-icon': '#F87171',
  '--clickable-text': '#E2E8F0',
  '--clickable-underline': 'rgba(255,255,255,0.2)',
  '--code-panel-bg': '#0F1218',
  '--tab-active-bg': 'rgba(255,255,255,0.06)',
  '--tab-active-border': 'rgba(255,255,255,0.08)',
  '--tab-hover-bg': 'rgba(255,255,255,0.03)',
  '--tab-close-hover': 'rgba(255,255,255,0.06)',
  '--plan-bg': 'rgba(0,0,0,0.15)',
} as const;

function makeCssBaseline(vars: Record<string, string>) {
  return {
    styleOverrides: {
      ':root': vars,
      body: {
        background: 'var(--body-gradient)',
        color: 'var(--text)',
        scrollbarWidth: 'thin' as const,
        '&::-webkit-scrollbar': { width: '6px', height: '6px' },
        '&::-webkit-scrollbar-thumb': {
          backgroundColor: 'var(--scrollbar-thumb)',
          borderRadius: '3px',
        },
        '&::-webkit-scrollbar-track': { backgroundColor: 'transparent' },
      },
      'code, pre': {
        fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
      },
    },
  };
}

function makeDrawer() {
  return {
    styleOverrides: {
      paper: {
        backgroundColor: 'var(--panel)',
        borderRight: '1px solid var(--border)',
      },
    },
  };
}

function makeTextField() {
  return {
    styleOverrides: {
      root: {
        '& .MuiOutlinedInput-root': {
          borderRadius: 'var(--radius-md)',
          '& fieldset': { borderColor: 'var(--border)' },
          '&:hover fieldset': { borderColor: 'var(--border-hover)' },
          '&.Mui-focused fieldset': {
            borderColor: 'var(--accent)',
            borderWidth: '1px',
            boxShadow: 'var(--focus)',
          },
        },
      },
    },
  };
}

export const lightTheme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: '#0D9488', light: '#14B8A6', dark: '#0F766E', contrastText: '#fff' },
    secondary: { main: '#7C3AED' },
    background: { default: '#FAFBFC', paper: '#FFFFFF' },
    text: { primary: '#0F172A', secondary: '#64748B' },
    divider: 'rgba(0,0,0,0.06)',
    success: { main: '#059669' },
    error: { main: '#DC2626' },
    warning: { main: '#F59E0B' },
    info: { main: '#2563EB' },
  },
  typography: sharedTypography,
  components: {
    ...sharedComponents,
    MuiCssBaseline: makeCssBaseline(lightVars),
    MuiDrawer: makeDrawer(),
    MuiTextField: makeTextField(),
  },
  shape: sharedShape,
});

export const darkTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#14B8A6', light: '#2DD4BF', dark: '#0D9488', contrastText: '#fff' },
    secondary: { main: '#A78BFA' },
    background: { default: '#0C0E12', paper: '#12151A' },
    text: { primary: '#E2E8F0', secondary: '#94A3B8' },
    divider: 'rgba(255,255,255,0.06)',
    success: { main: '#10B981' },
    error: { main: '#F87171' },
    warning: { main: '#FBBF24' },
    info: { main: '#60A5FA' },
  },
  typography: sharedTypography,
  components: {
    ...sharedComponents,
    MuiCssBaseline: makeCssBaseline(darkVars),
    MuiDrawer: makeDrawer(),
    MuiTextField: makeTextField(),
  },
  shape: sharedShape,
});

export default lightTheme;
