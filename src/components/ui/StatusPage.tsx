import { cn } from "@/utils/cn";

type Action = { label: string; href?: string; onClick?: () => void };

/**
 * One layout for the site's status pages (404, network error, crash): the logo plate where the
 * navbar sits, then a mono label, a serif title, a plain explanation, a terminal line in the
 * laptop's style that says what failed, and at most two actions. Always dark (`theme-dark`), so
 * it reads the same whichever theme was picked.
 */
export default function StatusPage({
  label,
  title,
  text,
  command,
  output,
  primary,
  secondary,
  overlay = false,
  headingLevel = 1,
}: {
  label: string;
  title: string;
  text: string;
  /** The terminal line: the command, and what it printed */
  command: string;
  output: string;
  primary: Action;
  secondary?: Action;
  /** Over the page (network error) instead of being the page (404, crash) */
  overlay?: boolean;
  /** 2 when it shares the document with the site (the small-screen gate), so the name stays the only h1 */
  headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h1";
  return (
    <main
      className={cn(
        "theme-dark flex min-h-[100svh] w-full flex-col bg-canvas text-ink",
        overlay && "fixed inset-0 z-[200] overflow-y-auto",
      )}
    >
      <div className="page-gutter pt-[max(0.75rem,env(safe-area-inset-top))]">
        <a
          href="/"
          aria-label="Bhyresh BS, back to the desk"
          className="inline-flex h-12 items-center rounded-[14px] border border-ink/10 bg-surface p-1.5 shadow-[inset_0_1px_0_rgb(var(--fg)/0.06)]"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px]">
            <img src="/media/logo-mark.png" alt="" className="h-[26px] w-[26px] object-contain" />
          </span>
        </a>
      </div>

      <div className="page-gutter flex flex-1 items-center py-16">
        <div className="w-full max-w-[34rem]">
          <p className="font-mono text-xs text-ink-3">{label}</p>
          <Heading className="mt-3 font-display text-[clamp(3rem,7vw,6rem)] font-normal leading-[0.95] tracking-[-0.02em] text-ink">
            {title}
          </Heading>
          <p className="mt-5 text-[17px] leading-[1.6] text-ink-2">{text}</p>

          <div className="mt-8 overflow-hidden rounded-[12px] border border-[#ffffff1a] bg-[#0d0e10] font-mono text-[13px] text-[#e6e8ec]">
            <div className="flex h-8 items-center border-b border-[#ffffff14] bg-[#16181b] px-4 text-xs text-[#8b919c]">bhyresh@workbench: ~</div>
            <div className="space-y-1 px-4 py-3">
              <p className="break-all">
                <span className="text-[#7ee0a1]">$</span> {command}
              </p>
              <p className="break-all text-[#ef6b63]">{output}</p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-2">
            <ActionLink action={primary} primary />
            {secondary && <ActionLink action={secondary} />}
          </div>
        </div>
      </div>
    </main>
  );
}

function ActionLink({ action, primary = false }: { action: Action; primary?: boolean }) {
  const className = primary
    ? "inline-flex h-11 items-center rounded-[10px] bg-ink px-5 text-[15px] font-medium text-canvas shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] transition-colors duration-200 hover:bg-ink/85"
    : "inline-flex h-11 items-center rounded-[10px] px-4 text-[15px] text-ink-2 transition-colors duration-200 hover:bg-ink/[0.06] hover:text-ink";
  return action.href ? (
    <a href={action.href} className={className}>
      {action.label}
    </a>
  ) : (
    <button type="button" onClick={action.onClick} className={className}>
      {action.label}
    </button>
  );
}
