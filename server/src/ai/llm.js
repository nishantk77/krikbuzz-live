// One small client for the Gemini API, with a time limit, a daily budget and a cooldown.
// Every caller must be ready for this to fail and must have its own fallback.

const API_KEY = process.env.GEMINI_API_KEY;
const BASE_URL =
  process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_MODEL = "gemini-3.1-flash-lite";

// The free tier allows only a few hundred requests a day, so each use has its own share.
const DAILY_LIMIT = Number(process.env.LLM_DAILY_LIMIT) || 400;
const PER_MINUTE_LIMIT = Number(process.env.LLM_PER_MINUTE_LIMIT) || 10;
const SHARE = { commentary: 0.5, ask: 0.3, moderation: 0.2 };
// Commentary runs on every ball, so it gets a smaller slice of each minute.
// That always leaves room for a fan's question or a chat message.
const COMMENTARY_PER_MINUTE = Math.max(1, Math.floor(PER_MINUTE_LIMIT * 0.4));

const state = {
  model: process.env.GEMINI_MODEL || null,
  day: "",
  used: { commentary: 0, ask: 0, moderation: 0 },
  minute: [],
  pausedUntil: 0,
  failures: 0,
  lastError: null,
  lastOkAt: null,
  lastLatencyMs: null,
};

export class LlmUnavailable extends Error {}

function resetIfNewDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (state.day !== today) {
    state.day = today;
    state.used = { commentary: 0, ask: 0, moderation: 0 };
  }
}

// True if this purpose still has budget left and the API is not cooling down.
export function canCall(purpose) {
  if (!API_KEY) return false;
  resetIfNewDay();
  const now = Date.now();
  if (now < state.pausedUntil) return false;
  state.minute = state.minute.filter((call) => call.time > now - 60000);
  if (state.minute.length >= PER_MINUTE_LIMIT) return false;
  if (purpose === "commentary") {
    const recent = state.minute.filter((call) => call.purpose === "commentary").length;
    if (recent >= COMMENTARY_PER_MINUTE) return false;
  }
  return state.used[purpose] < Math.floor(DAILY_LIMIT * SHARE[purpose]);
}

// Asks the API which models this key can use and picks a Flash-Lite one.
async function pickModel() {
  if (state.model) return state.model;
  try {
    const res = await fetch(`${BASE_URL}/models?pageSize=200`, {
      headers: { "x-goog-api-key": API_KEY },
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json();
    const names = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => m.name.replace("models/", ""))
      .filter((name) => /^gemini-[\d.]+-flash-lite$/.test(name))
      .sort((a, b) => parseFloat(b.split("-")[1]) - parseFloat(a.split("-")[1]));
    state.model = names[0] || DEFAULT_MODEL;
  } catch {
    state.model = DEFAULT_MODEL;
  }
  return state.model;
}

function fail(message, pauseMs) {
  state.failures += 1;
  state.lastError = { message, at: new Date().toISOString() };
  // After repeated failures, stop calling for a while instead of hammering the API.
  const pause = state.failures >= 5 ? 10 * 60000 : pauseMs;
  if (pause) state.pausedUntil = Date.now() + pause;
  throw new LlmUnavailable(message);
}

// Sends one prompt and returns the model's text. Throws LlmUnavailable on any problem.
export async function generate({ purpose, system, prompt, maxOutputTokens = 300, timeoutMs = 5000 }) {
  if (!canCall(purpose)) throw new LlmUnavailable("No budget, no key, or cooling down");

  const model = await pickModel();
  state.used[purpose] += 1;
  state.minute.push({ time: Date.now(), purpose });
  const startedAt = Date.now();

  let res;
  try {
    res = await fetch(`${BASE_URL}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    fail(err.name === "TimeoutError" ? "Timed out" : `Network error: ${err.message}`, 0);
  }

  if (res.status === 429) fail("Rate limited by the API (429)", 60000);
  if (!res.ok) fail(`API error ${res.status}`, res.status >= 500 ? 15000 : 0);

  const data = await res.json().catch(() => null);
  if (data?.promptFeedback?.blockReason) {
    return { text: "", blocked: true };
  }
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts
    .filter((part) => typeof part.text === "string" && !part.thought)
    .map((part) => part.text)
    .join("")
    .trim();
  if (!text) fail("Empty answer from the API", 0);

  state.failures = 0;
  state.lastOkAt = new Date().toISOString();
  state.lastLatencyMs = Date.now() - startedAt;
  return { text, blocked: false };
}

// For the admin status route, so a problem with the LLM can be seen without server logs.
export function llmStatus() {
  resetIfNewDay();
  return {
    configured: Boolean(API_KEY),
    model: state.model,
    dailyLimit: DAILY_LIMIT,
    usedToday: state.used,
    pausedUntil: state.pausedUntil > Date.now() ? new Date(state.pausedUntil).toISOString() : null,
    lastOkAt: state.lastOkAt,
    lastLatencyMs: state.lastLatencyMs,
    lastError: state.lastError,
  };
}
