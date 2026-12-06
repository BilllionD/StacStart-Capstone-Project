/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'] },
      colors: {
        // Contrast (WCAG 2.2): white on primary 6.1:1, primary on white 6.1:1. Focus ring uses
        // full primary so the indicator reaches 3:1 against white (the old #A9BBF0 was 1.9:1).
        primary: { DEFAULT: '#3157D5', hover: '#2446B8', soft: '#EEF2FD', ring: '#3157D5' },
        canvas: '#F7F8FA',
        surface: '#FFFFFF',
        ink: '#171923',
        // Brief's #737B8C fails AA at small sizes; this keeps the hue but reaches ~5.6:1.
        muted: '#5F6676',
        // Placeholders and tertiary text: 4.5:1 on white and on canvas (old #8A91A0 was 3.2:1).
        subtle: '#6B7282',
        // Decorative dividers and card edges only.
        line: '#E7EAF0',
        // Form-field borders: 3.2:1 against white so inputs are identifiable (WCAG 1.4.11).
        field: '#8A91A0',
        success: { DEFAULT: '#159A62', text: '#0F7A4D', soft: '#E8F6EF' },
        warning: { DEFAULT: '#D99522', text: '#8A5A0C', soft: '#FDF4E3' },
        // White on danger buttons: 5.5:1 (old #DC4545 was 4.2:1).
        danger: { DEFAULT: '#C23434', text: '#B93131', soft: '#FDECEC', hover: '#A82B2B' },
        info: { DEFAULT: '#3157D5', text: '#2446B8', soft: '#EEF2FD' },
      },
      fontSize: {
        'h1': ['1.625rem', { lineHeight: '2rem', fontWeight: '600', letterSpacing: '-0.01em' }],
        'h2': ['1.125rem', { lineHeight: '1.625rem', fontWeight: '600' }],
        'h3': ['0.9375rem', { lineHeight: '1.375rem', fontWeight: '600' }],
      },
      borderRadius: { card: '12px', ctl: '8px' },
      boxShadow: {
        card: '0 1px 2px rgba(23,25,35,0.04)',
        pop: '0 12px 32px -8px rgba(23,25,35,0.18), 0 2px 6px rgba(23,25,35,0.06)',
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
