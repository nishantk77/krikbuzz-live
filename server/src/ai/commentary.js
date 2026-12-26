import { prisma } from "../db.js";
import { generate, canCall } from "./llm.js";
import { templateCommentary } from "../lib/commentary.js";

// Lines already written, kept in memory so most balls need no database or LLM call.
const memory = new Map();

const SYSTEM = `You are a cricket commentator. Write ONE short, lively line (at most 20 words) for the delivery described in the JSON.
Rules:
- Use only the facts in the JSON. Do not add a score, a total, a milestone, a fielder, a field position or any other name.
- Do not write any number that is not in the JSON.
- No hashtags, no emojis, no quotes. Plain text, one line.`;

const WICKET_WORDS = /\b(out|wicket|bowled|caught|lbw|stumped|dismissed|departs|gone)\b/i;

// The facts given to the model. The same facts are the cache key.
function factsOf(ball) {
  return {
    bowler: ball.bowler,
    batter: ball.batter,
    runsOffBat: ball.runs,
    extras: ball.extraType ? { type: ball.extraType.replace("_", " "), runs: ball.extras } : null,
    wicket: ball.wicket ? ball.wicketType : null,
  };
}

export function keyOf(ball) {
  const outcome = ball.wicket
    ? `W:${ball.wicketType}`
    : ball.extraType
      ? `${ball.extraType}:${ball.runs}`
      : `R:${ball.runs}`;
  return `${ball.bowler}|${ball.batter}|${outcome}`;
}

// The guardrail: a line is used only if everything in it matches the ball.
export function isGrounded(line, ball) {
  if (!line || line.length > 160 || line.includes("\n")) return false;

  const allowed = new Set([ball.runs, ball.extras, ball.runs + ball.extras].map(String));
  const numbers = line.match(/\d+/g) || [];
  if (numbers.some((number) => !allowed.has(number))) return false;

  if (!ball.wicket && WICKET_WORDS.test(line)) return false;
  if (ball.runs !== 4 && /\b(four|boundary)\b/i.test(line)) return false;
  if (ball.runs !== 6 && /\b(six|sixer|maximum)\b/i.test(line)) return false;
  return true;
}

// Reads every saved line once at startup, so no ball ever waits for a cache lookup.
export async function loadCommentaryCache() {
  const rows = await prisma.commentaryCache.findMany();
  for (const row of rows) memory.set(row.key, row.line);
  return memory.size;
}

// A line that can go out with the ball itself, or null if the LLM should write one.
// Never waits: it is either the cached line, or the template when the LLM has no budget.
export function instantCommentary(ball) {
  const cached = memory.get(keyOf(ball));
  if (cached) return cached;
  return canCall("commentary") ? null : templateCommentary(ball);
}

// Asks the LLM for a line. Always returns one: the template is used if anything goes wrong.
export async function commentaryFor(ball) {
  const key = keyOf(ball);
  if (memory.has(key)) return { line: memory.get(key), source: "cache" };

  try {
    const { text } = await generate({
      purpose: "commentary",
      system: SYSTEM,
      prompt: JSON.stringify(factsOf(ball)),
      maxOutputTokens: 200,
      timeoutMs: 6000,
    });
    const line = text.replace(/^["'\s]+|["'\s]+$/g, "");
    if (isGrounded(line, ball)) {
      memory.set(key, line);
      await prisma.commentaryCache
        .upsert({ where: { key }, update: {}, create: { key, line } })
        .catch(() => {});
      return { line, source: "ai" };
    }
  } catch {
    // Any failure falls through to the template below.
  }
  return { line: templateCommentary(ball), source: "template" };
}
