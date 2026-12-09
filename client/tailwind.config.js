/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        royal: {
          50: '#eef2f9',
          100: '#d7e0f0',
          600: '#1c3b70',
          700: '#152d56',
          800: '#0f2447',
          900: '#091730',
        },
        gold: {
          100: '#fbf3d8',
          400: '#e0b94b',
          500: '#c59b27',
          600: '#a88118',
        },
      },
    },
  },
  plugins: [],
};
