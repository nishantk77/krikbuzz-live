import { prisma } from "../db.js";
import { broadcast } from "../realtime/hub.js";
import { toBallMessage } from "../lib/ball.js";
import { instantCommentary, commentaryFor } from "../ai/commentary.js";
import { scoreOver, getLeaderboard } from "../services/predictions.js";
import { TEAMS } from "./teams.js";
import {
  OVERS_PER_INNINGS,
  newInnings,
  nextBall,
  applyBall,
  scoreOf,
} from "./engine.js";

// One ball every 2.5 seconds. The brief asks for at least one every 3 seconds.
const TICK_MS = Number(process.env.BALL_INTERVAL_MS) || 2500;
const KEEP_BALLS_MS = 60 * 60 * 1000;
const PRUNE_EVERY_MS = 10 * 60 * 1000;

const sim = {
  matchId: "demo",
  running: false,
  busy: false,
  timer: null,
  cycle: 0,
  seq: 0,
  innings: null,
  // The over that has most recently started. Predictions for it are locked.
  started: { innings: 1, over: 0 },
  lastResult: null,
};

function battingOrder(cycle) {
  // The teams take turns to bat first.
  return cycle % 2 === 1 ? [TEAMS.A, TEAMS.B] : [TEAMS.B, TEAMS.A];
}

async function startNewCycle() {
  const match = await prisma.match.update({
    where: { id: sim.matchId },
    data: { cycle: { increment: 1 } },
  });
  sim.cycle = match.cycle;
  const [first, second] = battingOrder(sim.cycle);
  sim.innings = newInnings(1, first, second);
  sim.started = { innings: 1, over: 0 };
}

async function finishOver(innings, over, runs) {
  const bucket = await scoreOver({
    matchId: sim.matchId,
    cycle: sim.cycle,
    innings,
    over,
    runs,
  });
  broadcast(sim.matchId, { type: "over_end", cycle: sim.cycle, innings, over, runs, bucket });
  broadcast(sim.matchId, {
    type: "leaderboard",
    leaderboard: await getLeaderboard(sim.matchId, 10),
  });
}

async function finishInnings(score) {
  const message = { type: "innings_end", cycle: sim.cycle, innings: score.innings, score };

  if (score.innings === 1) {
    broadcast(sim.matchId, message);
    const [first, second] = battingOrder(sim.cycle);
    sim.innings = newInnings(2, second, first, score.runs + 1);
    sim.started = { innings: 2, over: 0 };
    return;
  }

  const chased = score.runs >= score.target;
  const tied = score.runs === score.target - 1;
  sim.lastResult = tied
    ? "Match tied"
    : chased
      ? `${score.battingTeam} won by ${10 - score.wickets} wickets`
      : `${score.bowlingTeam} won by ${score.target - 1 - score.runs} runs`;
  broadcast(sim.matchId, { ...message, result: sim.lastResult });

  // The demo match never stops. A new cycle starts with the very next ball.
  await startNewCycle();
}

// Runs after the ball has gone out, so a slow or failed LLM call never delays the feed.
async function addCommentary(row) {
  try {
    const { line, source } = await commentaryFor(row);
    await prisma.ball.update({
      where: { matchId_seq: { matchId: row.matchId, seq: row.seq } },
      data: { commentary: line },
    });
    broadcast(row.matchId, { type: "commentary", ballSeq: row.seq, line, source });
  } catch (err) {
    console.error("Commentary failed:", err.message);
  }
}

async function tick() {
  if (sim.busy) return;
  sim.busy = true;
  try {
    // Work on a copy, so the real state only changes after the ball is saved.
    const draft = structuredClone(sim.innings);
    const facts = nextBall(draft);
    sim.started = { innings: facts.innings, over: facts.over };
    const ended = applyBall(draft, facts);
    const score = scoreOf(draft);

    // Save first, then broadcast. The database is the single source of truth.
    const row = await prisma.ball.create({
      data: {
        matchId: sim.matchId,
        seq: sim.seq + 1,
        cycle: sim.cycle,
        ...facts,
        // A cached or template line goes out with the ball. An LLM line follows later.
        commentary: instantCommentary(facts),
        score,
        // The time is taken from this server's clock, the same clock the fans are compared with.
        createdAt: new Date(),
      },
    });
    sim.seq = row.seq;
    sim.innings = draft;
    broadcast(sim.matchId, toBallMessage(row));
    if (!row.commentary) addCommentary(row);

    if (ended.overEnded) await finishOver(facts.innings, ended.over, ended.overRuns);
    if (ended.inningsEnded) await finishInnings(score);
  } catch (err) {
    console.error("Simulator tick failed:", err.message);
  } finally {
    sim.busy = false;
  }
}

// Old balls are removed so the free database never fills up.
async function prune() {
  try {
    await prisma.ball.deleteMany({
      where: {
        matchId: sim.matchId,
        createdAt: { lt: new Date(Date.now() - KEEP_BALLS_MS) },
        seq: { lt: sim.seq - 50 },
      },
    });
  } catch (err) {
    console.error("Prune failed:", err.message);
  }
}

export function simulatorStatus() {
  return {
    status: sim.running ? "running" : "stopped",
    matchId: sim.matchId,
    cycle: sim.cycle,
    seq: sim.seq,
    score: sim.innings ? scoreOf(sim.innings) : null,
    lastResult: sim.lastResult,
  };
}

// True if this over has not started yet in the current cycle.
export function isOverOpen(innings, over) {
  if (!sim.running || over < 1 || over > OVERS_PER_INNINGS) return false;
  if (innings === sim.started.innings) return over > sim.started.over;
  return innings === 2 && sim.started.innings === 1;
}

export function currentCycle() {
  return sim.cycle;
}

export async function startSimulator() {
  if (sim.running) return simulatorStatus();

  // seq continues from the last saved ball, so it never repeats after a restart.
  const last = await prisma.ball.aggregate({
    where: { matchId: sim.matchId },
    _max: { seq: true },
  });
  sim.seq = last._max.seq ?? 0;
  await startNewCycle();

  sim.running = true;
  sim.timer = setInterval(tick, TICK_MS);
  setInterval(prune, PRUNE_EVERY_MS).unref();
  return simulatorStatus();
}

export function stopSimulator() {
  clearInterval(sim.timer);
  sim.running = false;
}
