// The JSON shape of a delivery, used by both the REST API and the WebSocket.
export function toBallMessage(row) {
  return {
    type: "ball",
    seq: row.seq,
    matchId: row.matchId,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    ball: row.ball,
    legal: row.legal,
    batter: row.batter,
    bowler: row.bowler,
    runs: row.runs,
    extras: row.extras,
    extraType: row.extraType,
    wicket: row.wicket,
    wicketType: row.wicketType,
    commentary: row.commentary,
    score: row.score,
    ts: row.createdAt,
  };
}
