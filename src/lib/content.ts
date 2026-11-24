/**
 * Site content in one place: the stop panels render it and the chat assistant (lib/rag)
 * answers from it, so the two never disagree.
 */

export interface Project {
  name: string;
  summary: string;
  badge: string;
  tags: string[];
  repo: string;
  live?: string;
  /** Not shown on the page until it has a real write-up (the assistant still knows it) */
  draft?: boolean;
}

// Picked from github.com/bhyreshbs: the AI/ML-leaning, most complete repos
export const PROJECTS: Project[] = [
  {
    name: "FraudMesh 3.0",
    summary: "Turns scattered fraud, KYC and device signals into one explainable attack case, and acts before money moves.",
    badge: "Hackathon · Fraud ML",
    tags: ["Python", "TypeScript", "Entity Graph", "Docker"],
    repo: "https://github.com/bhyreshbs/Fraud-Mesh",
  },
  {
    name: "COMS",
    summary: "Plain-English interface for provisioning AWS resources, with policy checks, approval workflows and audit logs.",
    badge: "AI · Cloud",
    tags: ["Python", "LLM", "AWS", "Docker"],
    repo: "https://github.com/bhyreshbs/COMS---Cloud-Orchestrator-and-Management-System",
    live: "https://coas.onrender.com",
  },
  {
    name: "AshaSaathi",
    summary: "Offline-first Android assistant for ASHA health workers: voice input, risk flagging and vaccine tracking, on-device.",
    badge: "Android · On-device AI",
    tags: ["Kotlin", "Jetpack Compose", "TFLite", "Whisper"],
    repo: "https://github.com/bhyreshbs/AshaSaathi",
  },
  {
    name: "Voyiq",
    summary: "AI trip planner and transport management platform with interactive maps, role-based access and Gemini itineraries.",
    badge: "Full-stack · AI",
    tags: ["Next.js", "React", "TypeScript", "LLM"],
    repo: "https://github.com/bhyreshbs/Voyiq",
    live: "https://voyiq-beryl.vercel.app",
  },
  {
    name: "PDF-Flux",
    summary: "Privacy-first PDF colour inverter with a live before/after preview and four inversion modes, built on Apache PDFBox.",
    badge: "Web app · PDF",
    tags: ["Java", "Spring Boot", "JavaScript", "Docker"],
    repo: "https://github.com/bhyreshbs/PDF-Flux",
  },
  {
    name: "KalaSethu",
    summary: "Digital marketplace for Indian art: live auctions, artist verification and community forums, powered by Firebase.",
    badge: "Full-stack · Marketplace",
    tags: ["Next.js", "TypeScript", "Firebase", "Zustand"],
    repo: "https://github.com/BUSETTY-SUGNESH/KalaSethu",
    live: "https://kala-sethu.vercel.app",
  },
  {
    name: "Smart Home IoT",
    summary: "ESP32 door lock, lights and sensors with a motion-triggered OpenCV camera, controlled remotely through Blynk.",
    badge: "IoT · Computer vision",
    tags: ["ESP32", "C++", "Python", "OpenCV"],
    repo: "https://github.com/bhyreshbs/Smart-Home-IoT",
  },
  {
    name: "Noti-Files",
    // The repo isn't public, so there is no description to draw from yet
    summary: "Notes and files project. A full write-up is coming soon.",
    badge: "Project",
    tags: ["In progress"],
    repo: "https://github.com/bhyreshbs/Noti-Files",
    draft: true,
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
  { id: "resume", name: "Résumé", value: "PDF", href: "/Resume.pdf", download: "Bhyresh_BS_Resume.pdf" },
] as const;
