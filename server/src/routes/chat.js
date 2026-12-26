import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { sendError, sendValidationError } from "../lib/errors.js";
import { createRateLimiter } from "../lib/rateLimit.js";
import { isMessageBlocked } from "../ai/moderate.js";
import { broadcast } from "../realtime/hub.js";

const router = Router({ mergeParams: true });

// The brief asks for at most 5 messages in 10 seconds per fan.
const allowMessage = createRateLimiter({ max: 5, windowMs: 10000 });

const chatSchema = z.object({
  text: z.string().trim().min(1).max(300),
});

function publicMessage(row) {
  return {
    id: row.id,
    matchId: row.matchId,
    user: { id: row.user.id, name: row.user.name },
    text: row.text,
    ts: row.createdAt,
  };
}

// Order of checks: login, input, rate limit, moderation. Only then save and broadcast.
router.post("/chat", requireAuth, async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { text } = parsed.data;

  const waitSeconds = allowMessage(req.user.id);
  if (waitSeconds > 0) {
    res.set("Retry-After", String(waitSeconds));
    return sendError(res, 429, "RATE_LIMITED", "Too many messages. Slow down.");
  }

  const moderation = await isMessageBlocked(text);
  if (moderation.blocked) {
    return sendError(res, 422, "MESSAGE_BLOCKED", "Message blocked by moderation");
  }

  const row = await prisma.chatMessage.create({
    data: { matchId: req.match.id, userId: req.user.id, text },
    include: { user: { select: { id: true, name: true } } },
  });
  const message = publicMessage(row);
  broadcast(req.match.id, { type: "chat", ...message });
  res.status(201).json({ message });
});

// The latest messages, oldest first, for a fan who has just opened the page.
router.get("/chat", async (req, res) => {
  const rows = await prisma.chatMessage.findMany({
    where: { matchId: req.match.id },
    orderBy: { id: "desc" },
    take: 50,
    include: { user: { select: { id: true, name: true } } },
  });
  res.json({ messages: rows.reverse().map(publicMessage) });
});

export default router;
