/*
 * Self-hosted fonts (replaces next/font/google). Latin files only where the package splits
 * them, matching the old `subsets: ["latin"]`; the variable fonts carry per-subset
 * unicode-ranges, so browsers fetch only the Latin file. The CSS variables that point at
 * these families are in styles/globals.css.
 */
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/caveat/latin-500.css";
