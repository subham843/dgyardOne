import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        // Option 2: Nordic Spruce & Terracotta Clay across Web & Desktop
        indigo: {
          50: '#E8F1EE',
          100: '#D1E3DD',
          200: '#A7CAC0',
          300: '#74ABA0',
          400: '#428A7C',
          500: '#1F6356',
          600: '#163A32',
          700: '#112E28',
          800: '#0D2620',
          900: '#0A1E1A',
          950: '#061512',
        },
        violet: {
          50: '#FDF0EB',
          100: '#FBE0D5',
          200: '#F5BEAA',
          300: '#EC9575',
          400: '#DC724B',
          500: '#C85A32',
          600: '#B04823',
          700: '#8F381B',
          800: '#722E18',
          900: '#5C2716',
          950: '#331208',
        },
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans Variable"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Display"',
          '"SF Pro Text"',
          '"Segoe UI"',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono Variable"',
          '"SF Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'monospace',
        ],
      },
      animation: {
        'ios-fade-up': 'none',
        'ios-scale-in': 'none',
        'ambient-float': 'none',
        shimmer: 'none',
      },
    },
  },
  plugins: [],
};

export default config;
