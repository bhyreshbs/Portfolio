import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/*
 * fix.md 1.2, updated for Vite 8 (Rolldown): `build.rollupOptions` is deprecated in favour of
 * `build.rolldownOptions`, and Rolldown deprecates `output.manualChunks` (and never supported
 * its object form) in favour of `output.codeSplitting` groups.
 */
export default defineConfig({
  plugins: [react()],
  // `@/…` imports, from the paths in tsconfig.app.json
  resolve: { tsconfigPaths: true },
  assetsInclude: ["**/*.glb", "**/*.ktx2"],
  server: { port: 3000 },
  preview: { port: 3100 },
  build: {
    target: "es2022",
    // three.js is ~1 MB minified on its own and can't be split further; it only loads with the
    // lazy 3D scene, after first paint. Every other chunk stays well under the default 500 kB.
    chunkSizeWarningLimit: 1024,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // A group holds only the modules its test matches. By default it also pulls in their
          // dependencies, which put zustand (shared by R3F and the page's store) in the r3f chunk
          // and made the first paint preload three.js.
          includeDependenciesRecursively: false,
          groups: [
            { name: "three", test: /[\\/]node_modules[\\/]three[\\/]/, priority: 20 },
            { name: "r3f", test: /[\\/]node_modules[\\/]@react-three[\\/]/, priority: 10 },
            // Long-lived vendor chunks for the first paint: they change less often than the app
            // code, so a deploy only invalidates the small app chunk
            { name: "react", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 10 },
            { name: "motion", test: /[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/, priority: 10 },
            { name: "gsap", test: /[\\/]node_modules[\\/](gsap|@gsap|lenis)[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
});
