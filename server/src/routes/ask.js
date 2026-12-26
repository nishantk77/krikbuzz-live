import { Router } from "express";
import { z } from "zod";
import { sendError, sendValidationError } from "../lib/errors.js";
import { createRateLimiter } from "../lib/rateLimit.js";
import { getMatchStats } from "../services/stats.js";
import { answerQuestion } from "../ai/ask.js";
import { currentCycle } from "../sim/simulator.js";

const router = Router({ mergeParams: true });

// Protects the LLM quota: 20 questions a minute from one address.
const allowQuestion = createRateLimiter({ max: 20, windowMs: 60000 });

const askSchema = z.object({
  question: z.string().trim().min(3).max(300),
});

// "Ask the match": the code works out the stats, the LLM only puts them into words.
router.post("/ask", async (req, res) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const waitSeconds = allowQuestion(req.ip);
  if (waitSeconds > 0) {
    res.set("Retry-After", String(waitSeconds));
    return sendError(res, 429, "RATE_LIMITED", "Too many questions. Try again in a moment.");
  }

  const stats = await getMatchStats(req.match, currentCycle());
  const { answer, source } = await answerQuestion(parsed.data.question, stats);
  res.json({ answer, source });
});

export default router;
