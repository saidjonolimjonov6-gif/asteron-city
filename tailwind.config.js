/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          900: '#050a18',
          800: '#0a1226',
          700: '#101b38',
          600: '#182548',
          500: '#22325c',
        },
        gold: {
          200: '#f9edbb',
          300: '#f5e08a',
          400: '#eccb5f',
          500: '#d4af37',
          600: '#b8912a',
          700: '#8f6f1f',
        },
      },
      fontFamily: {
        sans: ['Manrope', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
