// Template commentary. It uses only the facts of the ball, so it can never be wrong.
// It is the fallback when the LLM is slow, fails or is out of quota.
export function templateCommentary(ball) {
  const who = `${ball.bowler} to ${ball.batter}`;
  if (ball.wicket) return `${who}, OUT! ${ball.batter} is ${ball.wicketType}.`;
  if (ball.extraType === "wide") return `${who}, wide. One extra run.`;
  if (ball.extraType === "no_ball") {
    return ball.runs > 0
      ? `${who}, no ball, and ${ball.runs} off the bat as well.`
      : `${who}, no ball. One extra run.`;
  }
  if (ball.runs === 0) return `${who}, no run.`;
  if (ball.runs === 4) return `${who}, FOUR!`;
  if (ball.runs === 6) return `${who}, SIX!`;
  return `${who}, ${ball.runs} run${ball.runs === 1 ? "" : "s"}.`;
}
