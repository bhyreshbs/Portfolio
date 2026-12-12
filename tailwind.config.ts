import type { Config } from "tailwindcss";

/**
 * Theme-aware palette. `white` / `black` are remapped to CSS variables so every
 * existing `text-white/60`, `bg-white/5`, `bg-black/40`, `border-white/10`
 * utility follows the active theme (see :root / .light in globals.css):
 *   white → foreground ink (white in dark, near-black in light)
 *   black → shade colour   (black in dark, white in light)
 *   canvas → page background
 */
const config: Config = {
  content: [
    "./index.html",
    "./src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        white: "rgb(var(--fg) / <alpha-value>)",
        black: "rgb(var(--shade) / <alpha-value>)",
        canvas: "rgb(var(--bg) / <alpha-value>)",
        // Semantic roles (prefer these over white/xx in new code)
        ink: {
          DEFAULT: "rgb(var(--fg) / <alpha-value>)",
          2: "rgb(var(--fg-2) / <alpha-value>)",
          3: "rgb(var(--fg-3) / <alpha-value>)",
        },
        surface: "rgb(var(--surface) / <alpha-value>)",
        raised: "rgb(var(--raised) / <alpha-value>)",
        accent: "rgb(var(--accent) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "sans-serif"],
        mono: ["var(--font-geist-mono)", "monospace"],
        // Display serif: the hero name and the logo mark only
        display: ["var(--font-display)", "Georgia", "serif"],
      },
    },
  },
  plugins: [
    // The two page layouts (keep in step with src/utils/layout.ts): the section panel beside the desk on
    // wide screens, or stacked over it on phones and upright tablets (the camera's "tall" poses)
    ({ addVariant }: { addVariant: (name: string, query: string) => void }) => {
      addVariant("side", "@media (min-width: 768px) and (min-aspect-ratio: 85/100)");
      addVariant("stack", "@media (max-width: 767.98px), (max-aspect-ratio: 849/1000)");
      // a phone held sideways: side by side, but only ~400 px tall, so panels drop what they can
      addVariant("short", "@media (max-height: 520px)");
    },
  ],
};
export default config;
