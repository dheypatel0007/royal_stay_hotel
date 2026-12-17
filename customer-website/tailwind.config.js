/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#081326',
          900: '#0D1F3C',
          800: '#13294B',
          700: '#1D3C6B',
        },
        gold: {
          300: '#F2D679',
          400: '#E0B94B',
          500: '#C99738',
          600: '#A87C27',
        },
        cream: {
          50: '#FDFCF9',
          100: '#FAF6ED',
          200: '#F3EBDA',
        },
      },
      fontFamily: {
        sans: ['"DM Sans"', 'Arial', 'sans-serif'],
        display: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};
