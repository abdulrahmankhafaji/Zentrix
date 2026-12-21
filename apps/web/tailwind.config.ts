import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        emeraldBrand: {
          deep: '#064E3B',
          forest: '#052E24',
          DEFAULT: '#059669',
          bright: '#10B981',
          mint: '#34D399',
          soft: '#D1FAE5',
        },
        surface: {
          main: 'var(--bg-main)',
          secondary: 'var(--bg-secondary)',
          card: 'var(--bg-card)',
          sidebar: 'var(--bg-sidebar)',
        },
        ink: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
        },
        line: {
          DEFAULT: 'var(--border-color)',
          subtle: 'var(--divider-color)',
        },
      },
      fontFamily: {
        sans: ['var(--font-active)', 'Inter', 'system-ui', 'sans-serif'],
        arabic: ['IBM Plex Sans Arabic', 'Segoe UI', 'Tahoma', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(15, 23, 42, 0.03)',
        soft: '0 8px 30px rgba(6, 78, 59, 0.08)',
      },
    },
  },
  plugins: [],
};

export default config;
