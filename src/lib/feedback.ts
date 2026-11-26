/*
 * Feedback submissions: one insert-only row per message into a Supabase table, through the
 * project's REST endpoint (no client library, so nothing extra to download). The URL and the
 * publishable key are public by design; what keeps the table safe is its row-level security
 * (supabase/migrations: visitors can insert and nothing else) and the length check there.
 */

export const FEEDBACK_MAX = 500;

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** False until the project's URL and key are in the environment (see .env.example). */
export const feedbackConfigured = Boolean(URL && KEY);

const COOLDOWN_MS = 30_000;
const LAST_KEY = "feedback-sent-at";

export type FeedbackResult = "sent" | "too-soon" | "unconfigured" | "failed";

export async function sendFeedback(message: string): Promise<FeedbackResult> {
  if (!URL || !KEY) return "unconfigured";
  const text = message.trim().slice(0, FEEDBACK_MAX);
  if (!text) return "failed";
  try {
    const last = Number(localStorage.getItem(LAST_KEY) ?? 0);
    if (Date.now() - last < COOLDOWN_MS) return "too-soon";
  } catch {
    // storage blocked: no cooldown on this visit
  }
  try {
    const res = await fetch(`${URL}/rest/v1/feedback`, {
      method: "POST",
      headers: {
        apikey: KEY,
        Authorization: `Bearer ${KEY}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ message: text }),
    });
    if (!res.ok) return "failed";
    try {
      localStorage.setItem(LAST_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    return "sent";
  } catch {
    return "failed";
  }
}
