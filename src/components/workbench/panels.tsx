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
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { Download, Mail, PenLine, RotateCw, SquareTerminal } from "lucide-react";
import { holdProgress, pathProgress, scrollToHold, stopIndex } from "@/utils/scenePath";
import { SKILL_FLAGS, skillCommand, skillOutput } from "@/utils/skillsTerminal";
import { useScene } from "@/state/sceneStore";
import { cn } from "@/utils/cn";
import { setPerfPreference, usePerfPreference, type PerfPreference } from "@/utils/lowEnd";
import { ABOUT, CONTACT, GITHUB_REPOS, PROJECTS, type Project } from "@/lib/content";
import { useBrowser } from "@/utils/browser";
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
            {i > 0 && <span className="text-ink-3">, </span>}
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
      className="rounded-[4px] text-sm text-ink-2 underline decoration-ink/20 underline-offset-4 transition-colors duration-200 hover:text-ink hover:decoration-ink/60"
    >
      {children}
    </a>
  );
}

// Row height of the Work list: every row is this tall, so the indicator moves in whole rows
const WORK_ROW = 56;
// Depth by distance from the current project: the current name is full size, the rest step back
const WORK_SCALE = [1, 0.5, 0.42, 0.38, 0.36];
const WORK_FADE = [1, 0.55, 0.36, 0.26, 0.2];

/**
 * An extension's store link for the visitor's browser (utils/browser): Edge gets the Edge
 * Add-ons page, Firefox the Firefox one; where it isn't published yet (Chrome) a quiet note
 * instead of a link. Other browsers get every link there is.
 */
function StoreLinks({ project }: { project: Project }) {
  const browser = useBrowser();
  const stores = project.stores;
  if (!stores) return null;
  const mine = stores[browser];
  if (mine) {
    return "note" in mine ? (
      <span className="font-mono text-xs text-ink-3">{mine.note}</span>
    ) : (
      <TextLink href={mine.href}>{mine.label}</TextLink>
    );
  }
  return (
    <>
      {Object.values(stores).map((s) =>
        s && "href" in s ? (
          <TextLink key={s.href} href={s.href}>
            {s.label}
          </TextLink>
        ) : null,
      )}
    </>
  );
}

/** Which project the Work hold is on: the hold is split into one equal step per project. */
function useWorkIndex() {
  useEffect(() => {
    const n = PROJECTS.length;
    let frame = 0;
    const update = () => {
      frame = 0;
      const k = stopIndex("work");
      if (k < 0) return;
      const i = pathProgress() < k ? 0 : Math.min(n - 1, Math.floor(holdProgress("work") * n));
      if (useScene.getState().project !== i) useScene.getState().set({ project: i });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
}

/**
 * The Work section: one project at a time, in step with the monitor. A vertical list of names,
 * the current one large and the others smaller and fainter the further away they are, with a bar
 * that slides down the list to it (the navbar's marker, turned vertical). Under the list, the
 * current project's details. Scrolling steps through the projects; a name scrolls to its step.
 */
export function WorkPanel() {
  useWorkIndex();
  const active = useScene((s) => s.project);
  const n = PROJECTS.length;
  const p = PROJECTS[active] ?? PROJECTS[0];

  return (
    <div>
      {/* stacked layouts (phones, upright tablets): the current name, its place in the five, and a bar per
          project to jump to it; the list below is for side-by-side layouts */}
      <div className="side:hidden short:block">
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-display text-[40px] leading-none text-ink">{p.name}</span>
          <span className="font-mono text-xs tabular-nums text-ink-3">
            {String(active + 1).padStart(2, "0")} / {String(n).padStart(2, "0")}
          </span>
        </div>
        <div className="mt-3 flex gap-2">
          {PROJECTS.map((proj, i) => (
            <button
              key={proj.id}
              type="button"
              aria-label={proj.name}
              aria-current={i === active ? "true" : undefined}
              onClick={() => scrollToHold("work", (i + 0.5) / n)}
              className="group flex h-7 flex-1 items-center"
            >
              <span className={cn("h-[3px] w-full rounded-full transition-colors duration-300", i === active ? "bg-ink" : "bg-ink/15")} />
            </button>
          ))}
        </div>
      </div>
      <ol className="relative hidden side:block short:hidden" style={{ height: WORK_ROW * n }}>
        {/* the indicator: one bar that slides to the current row */}
        <span
          aria-hidden
          className="absolute left-0 top-0 w-[2px] rounded-full bg-ink transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{ height: WORK_ROW - 16, transform: `translateY(${active * WORK_ROW + 8}px)` }}
        />
        <span aria-hidden className="absolute bottom-2 left-0 top-2 w-[2px] rounded-full bg-ink/10" />
        {PROJECTS.map((proj, i) => {
          const d = Math.min(Math.abs(i - active), WORK_SCALE.length - 1);
          return (
            <li key={proj.id} style={{ height: WORK_ROW }}>
              <button
                type="button"
                onClick={() => scrollToHold("work", (i + 0.5) / n)}
                aria-current={i === active ? "true" : undefined}
                className="group flex h-full w-full items-center gap-4 pl-5 text-left"
              >
                <span
                  className={cn(
                    "w-6 shrink-0 font-mono text-[11px] tabular-nums transition-colors duration-300",
                    i === active ? "text-ink" : "text-ink-3 group-hover:text-ink-2",
                  )}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span
                  className="origin-left whitespace-nowrap font-display text-[48px] leading-none text-ink transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:opacity-80"
                  style={{ transform: `scale(${WORK_SCALE[d]}) translateX(${d * 10}px)`, opacity: WORK_FADE[d] }}
                >
                  {proj.name}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* the current project: what it is, and where to see it */}
      <div aria-live="polite" className="mt-6 min-h-[8.5rem] border-t border-ink/10 pt-4 stack:mt-1 stack:min-h-[7.5rem] stack:border-t-0 stack:pt-2">
        <motion.div key={p.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}>
          <p className="font-mono text-xs text-ink-3">{p.badge}</p>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{p.summary}</p>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <TextLink href={p.repo}>Code</TextLink>
            {p.live && <TextLink href={p.live.href}>{p.live.label}</TextLink>}
            <StoreLinks project={p} />
            <TextLink href={GITHUB_REPOS}>All repositories</TextLink>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

// ───────────────────────────── Feedback ─────────────────────────────

type SendState = "idle" | "sending" | "sent" | "too-soon" | "failed" | "unconfigured";

const SEND_NOTE: Record<SendState, string> = {
  idle: "",
  sending: "Sending",
  sent: "Sent. Thank you.",
  "too-soon": "You just sent one. Give it a moment before the next.",
  failed: "That didn't go through. Try again in a moment.",
  unconfigured: "Sending is coming soon. Your note still shows on the tablet.",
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
        className="block w-full resize-none rounded-[12px] border border-ink/10 bg-raised px-4 py-3 text-[15px] leading-relaxed text-ink placeholder:text-ink-3 focus:border-ink/40 focus:outline-none"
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
          className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-ink px-4 text-[14px] font-medium text-canvas transition-opacity duration-200 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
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
