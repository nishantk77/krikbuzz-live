// Pure cricket rules. No database and no timers here, so it is easy to test.

export const OVERS_PER_INNINGS = 10;
export const BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;

const WICKET_TYPES = ["bowled", "caught", "lbw", "run out", "stumped"];

// Chance of each outcome, out of 100.
const OUTCOMES = [
  { kind: "wide", weight: 4 },
  { kind: "no_ball", weight: 2 },
  { kind: "wicket", weight: 5 },
  { kind: "runs", runs: 0, weight: 30 },
  { kind: "runs", runs: 1, weight: 32 },
  { kind: "runs", runs: 2, weight: 8 },
  { kind: "runs", runs: 3, weight: 1 },
  { kind: "runs", runs: 4, weight: 12 },
  { kind: "runs", runs: 6, weight: 6 },
];
const NO_BALL_RUNS = [0, 0, 1, 1, 4, 6];

function pickOutcome(rng) {
  let roll = rng() * 100;
  for (const outcome of OUTCOMES) {
    roll -= outcome.weight;
    if (roll < 0) return outcome;
  }
  return OUTCOMES[OUTCOMES.length - 1];
}

export function newInnings(innings, battingTeam, bowlingTeam, target = null) {
  return {
    innings,
    battingTeam: battingTeam.name,
    bowlingTeam: bowlingTeam.name,
    batters: battingTeam.batters,
    bowlers: bowlingTeam.bowlers,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    striker: 0,
    nonStriker: 1,
    nextBatter: 2,
    overRuns: 0,
    target,
  };
}

// The over and ball number of the delivery that is about to be bowled.
export function currentOver(state) {
  return Math.floor(state.legalBalls / BALLS_PER_OVER) + 1;
}

// Decides what happens on the next delivery. Does not change the state.
export function nextBall(state, rng = Math.random) {
  const over = currentOver(state);
  const ball = {
    innings: state.innings,
    over,
    ball: (state.legalBalls % BALLS_PER_OVER) + 1,
    legal: true,
    batter: state.batters[state.striker],
    bowler: state.bowlers[(over - 1) % state.bowlers.length],
    runs: 0,
    extras: 0,
    extraType: null,
    wicket: false,
    wicketType: null,
  };

  const outcome = pickOutcome(rng);
  if (outcome.kind === "wide") {
    ball.legal = false;
    ball.extras = 1;
    ball.extraType = "wide";
  } else if (outcome.kind === "no_ball") {
    ball.legal = false;
    ball.extras = 1;
    ball.extraType = "no_ball";
    ball.runs = NO_BALL_RUNS[Math.floor(rng() * NO_BALL_RUNS.length)];
  } else if (outcome.kind === "wicket") {
    ball.wicket = true;
    ball.wicketType = WICKET_TYPES[Math.floor(rng() * WICKET_TYPES.length)];
  } else {
    ball.runs = outcome.runs;
  }
  return ball;
}

// Applies a delivery to the innings and reports what it ended.
export function applyBall(state, ball) {
  const total = ball.runs + ball.extras;
  const over = ball.over;
  state.runs += total;
  state.overRuns += total;

  if (ball.wicket) {
    state.wickets += 1;
    state.striker = state.nextBatter;
    state.nextBatter += 1;
  } else if (ball.runs % 2 === 1) {
    [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  }

  if (ball.legal) state.legalBalls += 1;

  const allOut = state.wickets >= MAX_WICKETS;
  const oversDone = state.legalBalls >= OVERS_PER_INNINGS * BALLS_PER_OVER;
  const chased = state.target !== null && state.runs >= state.target;
  const inningsEnded = allOut || oversDone || chased;
  const overEnded =
    inningsEnded || (ball.legal && state.legalBalls % BALLS_PER_OVER === 0);

  const result = { overEnded, inningsEnded, over, overRuns: state.overRuns };
  if (overEnded) {
    state.overRuns = 0;
    // Batters change ends when an over finishes.
    if (!inningsEnded) {
      [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
    }
  }
  return result;
}

// The scoreboard after the deliveries applied so far.
export function scoreOf(state) {
  const overs = state.legalBalls / BALLS_PER_OVER;
  return {
    innings: state.innings,
    battingTeam: state.battingTeam,
    bowlingTeam: state.bowlingTeam,
    runs: state.runs,
    wickets: state.wickets,
    overs: `${Math.floor(overs)}.${state.legalBalls % BALLS_PER_OVER}`,
    legalBalls: state.legalBalls,
    runRate: state.legalBalls === 0 ? 0 : Number((state.runs / overs).toFixed(2)),
    target: state.target,
  };
}

// Which prediction bucket a number of runs falls in.
export function bucketOf(runs) {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export const BUCKETS = ["0-5", "6-10", "11+"];

// 10 points for the right bucket, 3 for the bucket next to it, otherwise 0.
export function pointsFor(predicted, actual) {
  const distance = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  if (distance === 0) return 10;
  if (distance === 1) return 3;
  return 0;
}
