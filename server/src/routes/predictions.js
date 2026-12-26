import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { sendError, sendValidationError } from "../lib/errors.js";
import { getLeaderboard } from "../services/predictions.js";
import { BUCKETS, OVERS_PER_INNINGS } from "../sim/engine.js";
import { isOverOpen, currentCycle } from "../sim/simulator.js";

// mergeParams lets these routes read :id from /api/matches/:id
const router = Router({ mergeParams: true });

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(OVERS_PER_INNINGS),
  bucket: z.enum(BUCKETS),
});

function publicPrediction(row) {
  return {
    id: row.id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    bucket: row.bucket,
    points: row.points,
  };
}

// A fan predicts how many runs an over will produce, before that over starts.
router.post("/predictions", requireAuth, async (req, res) => {
  const parsed = predictionSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { innings, over, bucket } = parsed.data;

  // The lock: once the first ball of an over is bowled, it is too late.
  if (!isOverOpen(innings, over)) {
    return sendError(res, 409, "OVER_LOCKED", "Predictions for this over are closed");
  }

  try {
    const prediction = await prisma.prediction.create({
      data: {
        matchId: req.match.id,
        cycle: currentCycle(),
        innings,
        over,
        userId: req.user.id,
        bucket,
      },
    });
    return res.status(201).json({ prediction: publicPrediction(prediction) });
  } catch (err) {
    // The unique rule in the database allows one prediction per fan per over.
    if (err.code === "P2002") {
      return sendError(res, 409, "ALREADY_PREDICTED", "You have already predicted this over");
    }
    throw err;
  }
});

// The logged-in fan's own predictions for the match being played right now.
router.get("/predictions", requireAuth, async (req, res) => {
  const rows = await prisma.prediction.findMany({
    where: { matchId: req.match.id, cycle: currentCycle(), userId: req.user.id },
    orderBy: [{ innings: "asc" }, { over: "asc" }],
  });
  res.json({ predictions: rows.map(publicPrediction) });
});

router.get("/leaderboard", async (req, res) => {
  res.json({ leaderboard: await getLeaderboard(req.match.id) });
});

export default router;
