import { SKILL_GROUPS } from "@/lib/content";

/*
 * The skills "command": shared by the Skills panel (which picks the flag) and the laptop
 * screen in the 3D scene (which types the command and prints its output), so both always
 * show the same run.
 */

export type SkillFlag = "all" | (typeof SKILL_GROUPS)[number]["id"];

export const SKILL_FLAGS: { id: SkillFlag; label: string }[] = [
  { id: "all", label: "all" },
  ...SKILL_GROUPS.map((g) => ({ id: g.id, label: g.id })),
];

// The picked flag itself lives in the shared store (state/sceneStore: `skillFlag`).

export const skillCommand = (f: SkillFlag) => `skills --${f}`;

/** The groups a flag prints, and the summary line under them. */
export function skillOutput(f: SkillFlag) {
  const groups = SKILL_GROUPS.filter((g) => f === "all" || g.id === f);
  const count = groups.reduce((n, g) => n + g.skills.length, 0);
  const summary = f === "all" ? `${count} skills across ${groups.length} groups` : `${count} ${groups[0].title.toLowerCase()}`;
  return { groups, summary };
}
