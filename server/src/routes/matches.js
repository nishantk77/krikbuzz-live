import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { sendError, sendValidationError } from "../lib/errors.js";
import { toBallMessage } from "../lib/ball.js";
import { startSimulator, simulatorStatus } from "../sim/simulator.js";
import predictionRoutes from "./predictions.js";
import chatRoutes from "./chat.js";
import askRoutes from "./ask.js";

const router = Router();

const sinceSchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

function describe(match) {
  const live = simulatorStatus();
  const isLive = live.matchId === match.id;
  return {
    id: match.id,
    teamA: match.teamA,
    teamB: match.teamB,
    status: match.status,
    cycle: isLive ? live.cycle : match.cycle,
    lastSeq: isLive ? live.seq : null,
    score: isLive ? live.score : null,
    lastResult: isLive ? live.lastResult : null,
  };
}

// Every route with :id first checks that the match exists.
router.param("id", async (req, res, next, id) => {
  try {
    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) return sendError(res, 404, "MATCH_NOT_FOUND", "Match not found");
    req.match = match;
    next();
  } catch (err) {
    next(err);
  }
});

router.get("/", async (req, res) => {
  const matches = await prisma.match.findMany({ orderBy: { createdAt: "asc" } });
  res.json({ matches: matches.map(describe) });
});

router.get("/:id", (req, res) => {
  res.json({ match: describe(req.match) });
});

// Every ball after the given seq, in order.
router.get("/:id/balls", async (req, res) => {
  const parsed = sinceSchema.safeParse(req.query);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const rows = await prisma.ball.findMany({
    where: { matchId: req.match.id, seq: { gt: parsed.data.since } },
    orderBy: { seq: "asc" },
    take: 2000,
  });
  res.json({ balls: rows.map(toBallMessage) });
});

// Admin only. Starts the simulator if it is not already running.
router.post("/:id/simulate", requireAuth, requireAdmin, async (req, res) => {
  if (req.match.id !== "demo") {
    return sendError(res, 400, "NOT_SIMULATED", "Only the demo match is simulated");
  }
  res.json(await startSimulator());
});

// Predictions, leaderboard and chat all live under /api/matches/:id
router.use("/:id", predictionRoutes);
router.use("/:id", chatRoutes);
router.use("/:id", askRoutes);

export default router;
