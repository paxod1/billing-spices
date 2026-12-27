import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/context/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Roboto"', '"Google Sans"', '"Inter"', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#F4F9F1',
          100: '#E5F1DE',
          200: '#C9E2BA',
          300: '#A5CE8E',
          400: '#84B767',
          500: '#689D4B',
          600: '#55843B',
          700: '#43682F',
          800: '#375328',
          900: '#2E4523',
        },
      },
    },
  },
  plugins: [],
};
export default config;
