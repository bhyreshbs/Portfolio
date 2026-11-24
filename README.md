# Bhyresh BS: portfolio

A scroll-driven 3D desk: each section of the page is a camera stop on an object on the desk.

Built with Vite 8, React 19, react-three-fiber, drei, GSAP ScrollTrigger with Lenis, Zustand and Tailwind CSS.
Deployed on Vercel (`vercel.json`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on http://localhost:3000 |
| `npm run build` | Type check, production build, then prerender the page HTML into `dist/index.html` |
| `npm run preview` | Serve `dist/` on http://localhost:3100 |
| `npm run lint` | oxlint |
| `npm run check:assets` | Asset budgets for `public/models/v2` (see `perf-budget.json`) |

## Layout

- `src/components/workbench/`: the 3D scene (`Scene.tsx`), the desk objects and the section panels
- `src/state/sceneStore.ts`: shared state (current stop, theme, tier, skills flag)
- `src/scroll/setupScroll.ts`: Lenis smoothing and ScrollTrigger
- `public/<object>/`: the Draco-compressed GLB models; their Blender sources are in `assets-src/blender/`
- `audit/`: performance baselines, stills per camera stop, and the measurement harness

## Testing on a laptop with two GPUs (Windows)

Code cannot pick the GPU: browsers use the integrated one unless Windows is told otherwise.
Settings > System > Display > Graphics > add `msedge.exe`, `chrome.exe` (and any other browser you test in) >
**High performance**. On this machine Chrome is already set; Edge is not, so Edge renders on the Intel Iris Xe.

To see which GPU a run used: open the site in dev, or in production with `?perf`; the console logs
`[workbench] GPU: …` at startup. `chrome://gpu` / `edge://gpu` (GL_RENDERER) shows it too.
