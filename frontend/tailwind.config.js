/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Teal-ink — the ledger stamp. Primary actions, active nav, links.
        brand: {
          50: '#EAF3F1',
          100: '#D2E6E2',
          200: '#A6CDC6',
          300: '#79B4A9',
          400: '#4C9B8D',
          500: '#1F5F5B',
          600: '#194B48',
          700: '#123634',
          800: '#0E2A28',
          900: '#091E1C',
        },
        // Warm paper-to-ink neutrals — replaces the stock slate scale.
        ink: {
          50: '#FAF8F3',
          100: '#F1EDE3',
          200: '#E5DFD1',
          300: '#D2CAB8',
          400: '#B0A78F',
          500: '#8C8371',
          600: '#6B6355',
          700: '#4A443A',
          800: '#2E2A24',
          900: '#1A1815',
        },
        // Mustard — the highlighter dab. Applied edits, changed content.
        edit: {
          50: '#FBF3DE',
          100: '#F5E4B8',
          500: '#C99A2E',
          600: '#A67D22',
          700: '#7A5C1A',
          900: '#3E2F0D',
        },
        positive: '#3F7D53',
        danger: '#B3432B',
        warning: '#C99A2E',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderWidth: {
        3: '3px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(26,24,21,0.04)',
      },
      keyframes: {
        pulseGlow: {
          '0%, 100%': { opacity: '0.4' },
          '50%': { opacity: '0.9' },
        },
      },
      animation: {
        'pulse-glow': 'pulseGlow 2s infinite ease-in-out',
      },
      backgroundImage: {
        // A faint ledger-rule texture — used sparingly (sidebar only).
        rule: 'repeating-linear-gradient(to bottom, transparent, transparent 27px, rgba(26,24,21,0.05) 28px)',
        'rule-dark': 'repeating-linear-gradient(to bottom, transparent, transparent 27px, rgba(250,248,243,0.06) 28px)',
      },
    },
  },
  plugins: [],
};
