import type { IconType } from "react-icons";
import {
  SiAutodesk,
  SiC,
  SiCanvas,
  SiCplusplus,
  SiCss,
  SiGithub,
  SiHtml5,
  SiJavascript,
  SiMongodb,
  SiMysql,
  SiPostgresql,
  SiPrisma,
  SiPython,
  SiReact,
  SiSqlite,
  SiSupabase,
  SiTailwindcss,
  SiUnity,
  SiVercel,
  SiX,
} from "react-icons/si";
import { FaLinkedin } from "react-icons/fa";
import { VscTerminalPowershell } from "react-icons/vsc";
import { useRef, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, Download, Mail, PenLine, RotateCw, Send, SquareTerminal } from "lucide-react";
import { holdProgress } from "@/utils/scenePath";
import { SKILL_FLAGS, skillCommand, skillOutput } from "@/utils/skillsTerminal";
import { useScene } from "@/state/sceneStore";
import { cn } from "@/utils/cn";
import { setPerfPreference, usePerfPreference, type PerfPreference } from "@/utils/lowEnd";
import { ABOUT, CONTACT, GITHUB_REPOS, PROJECTS } from "@/lib/content";
import { FEEDBACK_MAX, feedbackConfigured, sendFeedback } from "@/lib/feedback";

/*
 * Section panels: the content that sits beside each camera stop. Quiet by design, the
 * object in the scene carries the colour. Later parts give each one an object-specific
 * treatment (the back of the polaroid, a terminal, the monitor's desktop).
 */

const YEAR = new Date().getFullYear();

// ───────────────────────────── About ─────────────────────────────

function SpecRow({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 py-3">
      <dt className="w-24 shrink-0 pt-0.5 font-mono text-xs text-ink-3">{term}</dt>
      <dd className="text-[15px] leading-relaxed text-ink">{children}</dd>
    </div>
  );
}

function subscribeScroll(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

/** Line under the About lede that follows the polaroid: a hint, then what you're looking at. */
export function FlipHint() {
  const turned = useSyncExternalStore(subscribeScroll, () => holdProgress("about", window.scrollY) > 0.35, () => false);
  return (
    <p className="flex items-center gap-2 font-mono text-xs text-ink-3">
      {turned ? <PenLine aria-hidden size={14} strokeWidth={1.75} /> : <RotateCw aria-hidden size={14} strokeWidth={1.75} />}
      {turned ? "The notes on the back" : "Keep scrolling to turn the photo over"}
    </p>
  );
}

export function AboutPanel() {
  return (
    <dl className="divide-y divide-ink/10 border-y border-ink/10">
      <SpecRow term="Education">{ABOUT.education}</SpecRow>
      <SpecRow term="Focus">{ABOUT.focus}</SpecRow>
      <SpecRow term="On GitHub">
        {ABOUT.github.map((g, i) => (
          <span key={g.label}>
            {i > 0 && <span className="text-ink-3"> · </span>}
            <span className="tabular-nums">{g.value}</span> <span className="text-ink-2">{g.label}</span>
          </span>
        ))}
      </SpecRow>
    </dl>
  );
}

// ───────────────────────────── Skills ─────────────────────────────

const SKILL_ICONS: Record<string, IconType> = {
  Python: SiPython,
  C: SiC,
  "C++": SiCplusplus,
  JavaScript: SiJavascript,
  PowerShell: VscTerminalPowershell,
  HTML5: SiHtml5,
  CSS3: SiCss,
  React: SiReact,
  "Tailwind CSS": SiTailwindcss,
  Prisma: SiPrisma,
  Vercel: SiVercel,
  PostgreSQL: SiPostgresql,
  Supabase: SiSupabase,
  MongoDB: SiMongodb,
  MySQL: SiMysql,
  SQLite: SiSqlite,
  GitHub: SiGithub,
  Unity: SiUnity,
  "Fusion 360": SiAutodesk,
  Canva: SiCanvas,
};

/** Line under the Skills lede: says what the flags do. */
export function SkillsHint() {
  return (
    <p className="flex items-center gap-2 font-mono text-xs text-ink-3">
      <SquareTerminal aria-hidden size={14} strokeWidth={1.75} />
      Pick a flag and it runs on the laptop
    </p>
  );
}

/**
 * A small terminal: the flags pick a skill group, the command and its output update here
 * and the same run plays on the laptop screen in the scene. Terminal colours stay dark in
 * both themes, like the laptop's.
 */
export function SkillsPanel() {
  const flag = useScene((s) => s.skillFlag);
  const { groups, summary } = skillOutput(flag);

  return (
    <div className="overflow-hidden rounded-[14px] border border-[#ffffff1a] bg-[#0d0e10] font-mono text-[13px] text-[#e6e8ec] shadow-[0_8px_24px_rgb(var(--shadow)/0.25)] [.light_&]:border-[#00000040]">
      <div className="flex h-9 items-center border-b border-[#ffffff14] bg-[#16181b] px-4 text-xs text-[#8b919c]">
        bhyresh@workbench: ~/skills
      </div>
      <div className="px-4 pb-4 pt-3">
        <p>
          <span className="text-[#7ee0a1]">$</span> {skillCommand(flag)}
        </p>

        {/* Flags: pick one to re-run the command */}
        <div role="radiogroup" aria-label="Skill group" className="mt-2.5 flex flex-wrap gap-1.5">
          {SKILL_FLAGS.map((f) => {
            const on = f.id === flag;
            return (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => useScene.getState().set({ skillFlag: f.id })}
                className={cn(
                  "rounded-[6px] border px-2 py-1 transition-colors duration-200",
                  on ? "border-[#7ee0a1]/40 bg-[#7ee0a1]/10 text-[#7ee0a1]" : "border-[#ffffff1a] text-[#8b919c] hover:border-[#ffffff33] hover:text-[#e6e8ec]"
                )}
              >
                --{f.label}
              </button>
            );
          })}
        </div>

        {/* Output: keyed by flag so a new run prints line by line */}
        <div key={flag} aria-live="polite" className="mt-3 min-h-[15rem] space-y-2.5">
          {groups.map((g, i) => (
            <motion.div
              key={g.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.15 + i * 0.07 }}
            >
              <p className="text-[#8b919c]"># {g.title.toLowerCase()}</p>
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {g.skills.map((name) => {
                  const Icon = SKILL_ICONS[name];
                  return (
                    <li key={name} className="flex items-center gap-1.5">
                      {Icon && <Icon aria-hidden size={12} className="text-[#8b919c]" />}
                      {name}
                    </li>
                  );
                })}
              </ul>
            </motion.div>
          ))}
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25, delay: 0.15 + groups.length * 0.07 }}
            className="pt-1 text-[#7ee0a1]"
          >
            ✓ {summary}
          </motion.p>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────────── Work ─────────────────────────────

function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="group inline-flex items-center gap-1 rounded-[4px] text-sm text-ink-2 transition-colors duration-200 hover:text-ink"
    >
      {children}
      <ArrowUpRight aria-hidden size={14} strokeWidth={1.75} className="text-ink-3 transition-colors duration-200 group-hover:text-ink" />
    </a>
  );
}

export function WorkPanel() {
  const projects = PROJECTS.filter((p) => !p.draft);
  return (
    <>
      <ol className="divide-y divide-ink/10 border-y border-ink/10">
        {projects.map((p) => (
          <li key={p.name} className="py-4">
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="text-[17px] font-medium text-ink">{p.name}</h3>
              <span className="shrink-0 font-mono text-xs text-ink-3">{p.badge}</span>
            </div>
            <p className="mt-1 text-sm leading-relaxed text-ink-2">{p.summary}</p>
            <div className="mt-2 flex gap-4">
              <TextLink href={p.repo}>Code</TextLink>
              {p.live && <TextLink href={p.live}>Live demo</TextLink>}
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-4">
        <TextLink href={GITHUB_REPOS}>All repositories on GitHub</TextLink>
      </div>
    </>
  );
}

// ───────────────────────────── Feedback ─────────────────────────────

type SendState = "idle" | "sending" | "sent" | "too-soon" | "failed" | "unconfigured";

const SEND_NOTE: Record<SendState, string> = {
  idle: "",
  sending: "Sending…",
  sent: "Sent. Thank you.",
  "too-soon": "You just sent one. Give it a moment before the next.",
  failed: "That didn't go through. Try again in a moment.",
  unconfigured: "Sending is switched off right now.",
};

/**
 * The Feedback form. What is typed goes straight into the shared store, and the tablet on the
 * desk writes it out by hand as it arrives (objects.tsx TabletWithPen), line by line, spaces and
 * line breaks included.
 */
export function FeedbackPanel() {
  const text = useScene((s) => s.feedback);
  const [state, setState] = useState<SendState>(feedbackConfigured ? "idle" : "unconfigured");
  const trap = useRef<HTMLInputElement>(null);

  const edit = (value: string) => {
    // the store wakes the 3D scene (it re-draws on any change), so the pen starts moving at once
    useScene.getState().set({ feedback: value.slice(0, FEEDBACK_MAX), feedbackAt: performance.now() });
    if (state !== "sending" && state !== "unconfigured") setState("idle");
  };

  const send = async () => {
    const message = useScene.getState().feedback;
    if (!message.trim() || state === "sending") return;
    if (trap.current?.value) {
      // a bot filled the hidden field: look like it worked, send nothing
      useScene.getState().set({ feedback: "", feedbackAt: performance.now() });
      setState("sent");
      return;
    }
    setState("sending");
    const result = await sendFeedback(message);
    setState(result);
    if (result === "sent") useScene.getState().set({ feedback: "", feedbackAt: performance.now() });
  };

  const empty = text.trim().length === 0;
  const canSend = !empty && state !== "sending" && state !== "unconfigured";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-3"
    >
      <label htmlFor="feedback-text" className="sr-only">
        Your feedback
      </label>
      <textarea
        id="feedback-text"
        value={text}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            void send();
          }
        }}
        maxLength={FEEDBACK_MAX}
        rows={6}
        placeholder="Write here and watch the tablet"
        className="block w-full resize-none rounded-[12px] border border-ink/10 bg-raised px-4 py-3 text-[15px] leading-relaxed text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
      />
      {/* honeypot: people never see or fill this */}
      <input ref={trap} type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <div className="flex items-center justify-between gap-4">
        <span className="font-mono text-xs text-ink-3" aria-live="polite">
          {SEND_NOTE[state] || `${text.length} / ${FEEDBACK_MAX}`}
        </span>
        <button
          type="submit"
          disabled={!canSend}
          className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-accent px-4 text-[14px] font-medium text-[#1a1208] transition-opacity duration-200 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send aria-hidden size={15} strokeWidth={2} />
          Send
        </button>
      </div>
    </form>
  );
}

// ───────────────────────────── Contact ─────────────────────────────

const CONTACT_ICONS: Record<string, React.ReactNode> = {
  email: <Mail size={18} strokeWidth={1.75} />,
  linkedin: <FaLinkedin size={17} />,
  github: <SiGithub size={16} />,
  x: <SiX size={15} />,
  resume: <Download size={18} strokeWidth={1.75} />,
};

const PERF_OPTIONS: { id: PerfPreference; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "Match my device" },
  { id: "high", label: "Full", hint: "Soft shadows and full resolution" },
  { id: "medium", label: "Balanced", hint: "Lighter shadows" },
  { id: "low", label: "Lite", hint: "A still frame, no animation" },
];

/** Graphics quality: lets a visitor override the automatic device tier. */
function GraphicsSwitch() {
  const pref = usePerfPreference();
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs text-ink-3">Graphics</span>
      <div role="radiogroup" aria-label="Graphics quality" className="flex rounded-[8px] border border-ink/10 p-0.5">
        {PERF_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={pref === o.id}
            title={o.hint}
            onClick={() => setPerfPreference(o.id)}
            className={cn(
              "rounded-[6px] px-2.5 py-1 text-xs transition-colors duration-200",
              pref === o.id ? "bg-ink/10 text-ink" : "text-ink-3 hover:text-ink"
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ContactPanel() {
  return (
    <>
      <ul className="divide-y divide-ink/10 border-y border-ink/10">
        {CONTACT.map((c) => (
          <li key={c.id}>
            <a
              href={c.href}
              {...("external" in c && c.external ? { target: "_blank", rel: "noreferrer" } : null)}
              {...("download" in c ? { download: c.download } : null)}
              className="group -mx-3 flex h-14 items-center gap-3 rounded-[10px] px-3 transition-colors duration-200 hover:bg-ink/[0.05]"
            >
              <span aria-hidden className="flex w-5 justify-center text-ink-3 transition-colors duration-200 group-hover:text-ink">
                {CONTACT_ICONS[c.id]}
              </span>
              <span className="w-20 text-[15px] text-ink">{c.name}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-2">{c.value}</span>
              <ArrowUpRight aria-hidden size={16} strokeWidth={1.75} className="text-ink-3 transition-colors duration-200 group-hover:text-ink" />
            </a>
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        {/* prerendered at build time; the visitor's year can differ right after New Year */}
        <span className="text-xs text-ink-3" suppressHydrationWarning>
          © {YEAR} Bhyresh BS
        </span>
        <GraphicsSwitch />
      </div>
    </>
  );
}
