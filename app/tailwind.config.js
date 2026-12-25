/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['selector', '[data-theme="darcula"], [data-theme="github-dark"], [data-theme="nord-frost"]'],
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Inter Variable"',
          'Inter',
          '"PingFang SC"',
          '"Microsoft YaHei UI"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono Variable"',
          '"JetBrains Mono"',
          '"Cascadia Code"',
          '"Fira Code"',
          'Consolas',
          '"Courier New"',
          'monospace',
        ],
      },
      colors: {
        theme: {
          app: 'var(--bg-app)',
          header: 'var(--bg-header)',
          sidebar: 'var(--bg-sidebar)',
          panel: 'var(--bg-panel)',
          subbar: 'var(--bg-subbar)',
          card: 'var(--bg-card)',
          'card-hover': 'var(--bg-card-hover)',
          input: 'var(--bg-input)',
          hover: 'var(--bg-hover)',
          active: 'var(--bg-active)',
          'active-text': 'var(--text-active)',
          'active-dim': 'var(--text-active-dim)',
          border: 'var(--border)',
          'border-subtle': 'var(--border-subtle)',
          'border-card': 'var(--border-card)',
          'border-active': 'var(--border-active)',
          main: 'var(--text-main)',
          muted: 'var(--text-muted)',
          dim: 'var(--text-dim)',
          accent: 'var(--accent)',
          'accent-hover': 'var(--accent-hover)',
          cta: 'var(--bg-cta)',
          'cta-hover': 'var(--bg-cta-hover)',
          'cta-text': 'var(--text-cta)',
        }
      }
    },
  },
  plugins: [],
}
