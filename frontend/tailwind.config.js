/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#FAF4F2', ink: '#1F0D10', primary: '#C8243A', deep: '#5A1420', blush: '#F5D9D6',
        muted: '#8C7476', venous: '#568FC7', oxy: '#D95860',
      },
      fontFamily: {
        display: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
        body: ['Geist', 'system-ui', 'sans-serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'monospace'],
      },
      letterSpacing: { tightish: '-0.02em', tighter2: '-0.035em' },
    },
  },
  plugins: [],
};
