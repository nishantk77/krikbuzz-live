import { prisma } from "../db.js";
import { BUCKETS, bucketOf, pointsFor } from "../sim/engine.js";

// Called when an over ends. Gives points to every prediction made for that over.
export async function scoreOver({ matchId, cycle, innings, over, runs }) {
  const actual = bucketOf(runs);
  for (const bucket of BUCKETS) {
    await prisma.prediction.updateMany({
      where: { matchId, cycle, innings, over, bucket, points: null },
      data: { points: pointsFor(bucket, actual) },
    });
  }
  return actual;
}

// Total points per fan for a match, highest first.
export async function getLeaderboard(matchId, limit = 100) {
  const totals = await prisma.prediction.groupBy({
    by: ["userId"],
    where: { matchId },
    _sum: { points: true },
    _count: { _all: true },
  });
  if (totals.length === 0) return [];

  const users = await prisma.user.findMany({
    where: { id: { in: totals.map((t) => t.userId) } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(users.map((u) => [u.id, u.name]));

  return totals
    .map((t) => ({
      userId: t.userId,
      name: nameOf.get(t.userId) || "Fan",
      points: t._sum.points || 0,
      predictions: t._count._all,
    }))
    .sort((a, b) => b.points - a.points || a.userId - b.userId)
    .slice(0, limit)
    .map((entry, index) => ({ rank: index + 1, ...entry }));
}
