import { prisma } from "../db.js";
import { BALLS_PER_OVER, OVERS_PER_INNINGS } from "../sim/engine.js";

const oversText = (legalBalls) => `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;

// Builds every number "Ask the match" is allowed to use, straight from the stored balls.
export function buildStats(balls, match, cycle) {
  const innings = [];
  const batters = new Map();
  const bowlers = new Map();

  for (const ball of balls) {
    let inn = innings.find((entry) => entry.innings === ball.innings);
    if (!inn) {
      inn = {
        innings: ball.innings,
        battingTeam: ball.score.battingTeam,
        bowlingTeam: ball.score.bowlingTeam,
        runs: 0, wickets: 0, legalBalls: 0, fours: 0, sixes: 0, wides: 0, noBalls: 0,
        target: ball.score.target,
        overRuns: {},
      };
      innings.push(inn);
    }
    const total = ball.runs + ball.extras;
    inn.runs += total;
    inn.overRuns[ball.over] = (inn.overRuns[ball.over] || 0) + total;
    if (ball.legal) inn.legalBalls += 1;
    if (ball.wicket) inn.wickets += 1;
    if (ball.runs === 4) inn.fours += 1;
    if (ball.runs === 6) inn.sixes += 1;
    if (ball.extraType === "wide") inn.wides += 1;
    if (ball.extraType === "no_ball") inn.noBalls += 1;

    const batterKey = `${ball.innings}|${ball.batter}`;
    const batter = batters.get(batterKey) || {
      name: ball.batter, team: inn.battingTeam, innings: ball.innings,
      runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null,
    };
    batter.runs += ball.runs;
    if (ball.extraType !== "wide") batter.balls += 1;
    if (ball.runs === 4) batter.fours += 1;
    if (ball.runs === 6) batter.sixes += 1;
    if (ball.wicket) {
      batter.out = true;
      batter.dismissal = ball.wicketType;
    }
    batters.set(batterKey, batter);

    const bowlerKey = `${ball.innings}|${ball.bowler}`;
    const bowler = bowlers.get(bowlerKey) || {
      name: ball.bowler, team: inn.bowlingTeam, innings: ball.innings,
      legalBalls: 0, runsConceded: 0, wickets: 0,
    };
    bowler.runsConceded += total;
    if (ball.legal) bowler.legalBalls += 1;
    if (ball.wicket && ball.wicketType !== "run out") bowler.wickets += 1;
    bowlers.set(bowlerKey, bowler);
  }

  const batterList = [...batters.values()].sort((a, b) => b.runs - a.runs);
  const bowlerList = [...bowlers.values()]
    .map(({ legalBalls, ...rest }) => ({ ...rest, overs: oversText(legalBalls) }))
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);

  const inningsList = innings.map(({ legalBalls, overRuns, ...inn }) => ({
    ...inn,
    overs: oversText(legalBalls),
    runRate: legalBalls ? Number((inn.runs / (legalBalls / BALLS_PER_OVER)).toFixed(2)) : 0,
    runsPerOver: overRuns,
  }));

  const current = innings[innings.length - 1];
  const last = balls[balls.length - 1];
  const lastWicket = [...balls].reverse().find((ball) => ball.wicket);
  const stats = {
    note: "These are the stats of the match being played right now. The demo match restarts when it ends.",
    match: `${match.teamA} vs ${match.teamB}`,
    matchNumber: cycle,
    format: `${OVERS_PER_INNINGS} overs per innings`,
    status: balls.length ? "in progress" : "about to start",
    innings: inningsList,
    batters: batterList,
    bowlers: bowlerList,
    topScorer: batterList[0] ? { name: batterList[0].name, team: batterList[0].team, runs: batterList[0].runs, balls: batterList[0].balls } : null,
    topWicketTaker: bowlerList[0] && bowlerList[0].wickets > 0
      ? { name: bowlerList[0].name, team: bowlerList[0].team, wickets: bowlerList[0].wickets, runsConceded: bowlerList[0].runsConceded }
      : null,
    onStrikeLastBall: last ? last.batter : null,
    currentBowler: last ? last.bowler : null,
    lastWicket: lastWicket
      ? { batter: lastWicket.batter, bowler: lastWicket.bowler, how: lastWicket.wicketType, innings: lastWicket.innings, over: lastWicket.over }
      : null,
    chase: null,
  };

  if (current && current.innings === 2 && current.target) {
    stats.chase = {
      target: current.target,
      runsNeeded: Math.max(current.target - current.runs, 0),
      ballsLeft: OVERS_PER_INNINGS * BALLS_PER_OVER - current.legalBalls,
    };
  }
  return stats;
}

export async function getMatchStats(match, cycle) {
  const balls = await prisma.ball.findMany({
    where: { matchId: match.id, cycle },
    orderBy: { seq: "asc" },
  });
  return buildStats(balls, match, cycle);
}
