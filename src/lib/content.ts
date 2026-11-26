/**
 * Site content in one place: the stop panels render it.
 */

/**
 * What the monitor shows for a project (MonitorScreen): an image (a screenshot or a 16:9 title
 * image in public/media/work), or a before/after pair (an image tool shows its own output best).
 * A missing image leaves the screen dark until the file is added.
 */
export type ProjectScreen = { kind: "image"; src: string } | { kind: "compare"; before: string; after: string };

/** Browsers a store link can be picked for (utils/browser). */
export type Browser = "chrome" | "edge" | "firefox" | "opera" | "brave" | "safari" | "other";

/**
 * Where to get a browser extension, per browser: a link, or a note where it isn't published yet.
 * The link shown is the one for the visitor's own browser; browsers without an entry get every link.
 */
export type StoreLinks = Partial<Record<Browser, { label: string; href: string } | { note: string }>>;

export interface Project {
  id: string;
  name: string;
  summary: string;
  badge: string;
  repo: string;
  live?: { label: string; href: string };
  /** For a browser extension: its store page per browser, chosen for the visitor (WorkPanel) */
  stores?: StoreLinks;
  /** Left out until the picture exists: a missing file would still be requested on every visit */
  screen?: ProjectScreen;
}

// The Work section, in order: each one takes the monitor in turn as the visitor scrolls
export const PROJECTS: Project[] = [
  {
    id: "lumen",
    name: "Lumen",
    summary:
      "Low-light image restoration: Retinexformer with quality-guided refinements that step in only where a residual problem is detected. 25.15 dB PSNR on LOL-v1.",
    badge: "Computer vision",
    repo: "https://github.com/bhyreshbs/LUMEN-LUMinance-Enhancement-Network",
    screen: { kind: "compare", before: "/media/work/lumen-before.webp", after: "/media/work/lumen-after.webp" },
  },
  {
    id: "nivra",
    name: "Nivra",
    summary:
      "A local-first browser extension that turns any PDF dark, inverted or high-contrast in real time, without uploading or changing the file.",
    badge: "Browser extension",
    repo: "https://github.com/bhyreshbs/Nivra",
    stores: {
      edge: { label: "Get it for Edge", href: "https://microsoftedge.microsoft.com/addons/detail/kecobckfpgekkaempmadljlmfplkbalp" },
      firefox: { label: "Get it for Firefox", href: "https://addons.mozilla.org/en-US/firefox/addon/nivra-dark-mode-pdf-viewer/" },
      chrome: { note: "Not yet published for Chrome" },
      brave: { note: "Not yet published for Brave" },
      opera: { note: "Awaiting review for Opera" },
    },
    screen: { kind: "image", src: "/media/work/nivra.webp" },
  },
  {
    id: "noti-files",
    name: "Noti-Files",
    summary:
      "A Windows tray app that tells you when a file is saved, renamed, moved or downloaded, with one click to open it. Local and offline.",
    badge: "Windows, .NET",
    repo: "https://github.com/bhyreshbs/Noti-Files",
    screen: { kind: "image", src: "/media/work/noti-files.webp" },
  },
  {
    id: "coms",
    name: "COMS",
    summary:
      "Plain-English cloud provisioning: an LLM parses the request, policy checks and approvals gate it, and every action is logged.",
    badge: "AI, Cloud",
    repo: "https://github.com/bhyreshbs/COMS---Cloud-Orchestrator-and-Management-System",
    live: { label: "Live demo", href: "https://coas.onrender.com" },
    screen: { kind: "image", src: "/media/work/coms.webp" },
  },
  {
    id: "pdf-flux",
    name: "PDF-Flux",
    summary:
      "A privacy-first PDF colour inverter on Apache PDFBox: four inversion modes, page ranges, batch uploads and a live before/after preview.",
    badge: "Web app, Java",
    repo: "https://github.com/bhyreshbs/PDF-Flux",
    screen: { kind: "image", src: "/media/work/pdf-flux.webp" },
  },
];

export const GITHUB_REPOS = "https://github.com/bhyreshbs?tab=repositories";

export const ABOUT = {
  statement:
    "I build intelligent products and interactive web experiences where engineering, machine learning and design work together.",
  education: "B.Tech, Artificial Intelligence and Machine Learning",
  focus: "Machine learning, LLM apps, computer vision, agentic AI",
  // Figures from github.com/bhyreshbs (public, non-fork repos)
  github: [
    { value: 10, label: "public repos" },
    { value: 4, label: "live demos" },
    { value: 6, label: "languages shipped" },
  ],
};

export const SKILL_GROUPS = [
  { id: "languages", title: "Languages", skills: ["Python", "C", "C++", "JavaScript", "PowerShell", "HTML5", "CSS3"] },
  { id: "frameworks", title: "Frameworks", skills: ["React", "Tailwind CSS", "Prisma", "Vercel"] },
  { id: "databases", title: "Databases", skills: ["PostgreSQL", "Supabase", "MongoDB", "MySQL", "SQLite"] },
  { id: "tools", title: "Tools", skills: ["GitHub", "Unity", "Fusion 360", "Canva"] },
] as const;

export const CONTACT = [
  { id: "email", name: "Email", value: "bhyreshbs926@gmail.com", href: "mailto:bhyreshbs926@gmail.com" },
  { id: "linkedin", name: "LinkedIn", value: "in/bhyresh-bs", href: "https://www.linkedin.com/in/bhyresh-bs-1a1000380/", external: true },
  { id: "github", name: "GitHub", value: "bhyreshbs", href: "https://github.com/bhyreshbs", external: true },
  { id: "x", name: "X", value: "@bhyreshbs", href: "https://x.com/bhyreshbs", external: true },
  { id: "resume", name: "Resume", value: "PDF", href: "/Resume.pdf", download: "Bhyresh_BS_Resume.pdf" },
] as const;
