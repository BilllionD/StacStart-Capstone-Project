/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'] },
      colors: {
        // ShelfFlow palette. Contrast (WCAG 2.2): white on emerald 4.6:1 (AA, just);
        // primary text/links use the darker hover shade (6.4:1 on white, 6.0:1 on cream).
        primary: { DEFAULT: '#16856B', hover: '#116B56', text: '#116B56', soft: '#E7F4EF', ring: '#16856B' },
        // Deep teal brand colour: sidebar and auth hero. White on teal 12.3:1.
        brand: { DEFAULT: '#123B3A', 800: '#1B4A48', fg: '#D0D8D8' },
        // Warm amber: highlights only, always with charcoal text (7.2:1). Never white on amber.
        highlight: '#F2B544',
        canvas: '#F7F8F3',
        surface: '#FFFFFF',
        ink: '#253332',
        muted: '#5C6B69',
        // Placeholders and tertiary text: 4.9:1 on cream.
        subtle: '#626F6D',
        // Decorative dividers and card edges only.
        line: '#E3E7E1',
        // Form-field borders: 3.1:1 against white (WCAG 1.4.11).
        field: '#87918F',
        // Neutral fills (chips, tracks, skeletons) and their stronger hover/edge shade.
        fill: { DEFAULT: '#EEF0EA', strong: '#CDD3CC' },
        success: { DEFAULT: '#16856B', text: '#0F6B55', soft: '#E7F4EF' },
        // DEFAULT is amber for fills/dots; icon uses the darker shade (4.25:1 on white).
        warning: { DEFAULT: '#F2B544', icon: '#A86F0E', text: '#8A5A0C', soft: '#FDF3DC' },
        // White on danger buttons: 5.5:1.
        danger: { DEFAULT: '#C23434', text: '#B93131', soft: '#FDECEC', hover: '#A82B2B' },
        info: { DEFAULT: '#123B3A', text: '#123B3A', soft: '#E6EEED' },
      },
      fontSize: {
        'h1': ['1.625rem', { lineHeight: '2rem', fontWeight: '600', letterSpacing: '-0.01em' }],
        'h2': ['1.125rem', { lineHeight: '1.625rem', fontWeight: '600' }],
        'h3': ['0.9375rem', { lineHeight: '1.375rem', fontWeight: '600' }],
      },
      borderRadius: { card: '12px', ctl: '8px' },
      boxShadow: {
        card: '0 1px 2px rgba(37,51,50,0.04)',
        pop: '0 12px 32px -8px rgba(37,51,50,0.18), 0 2px 6px rgba(37,51,50,0.06)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': { from: { transform: 'translateY(12px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        'slide-left': { from: { transform: 'translateX(24px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'slide-up': 'slide-up 180ms ease-out',
        'slide-left': 'slide-left 200ms ease-out',
      },
    },
  },
  plugins: [],
};
