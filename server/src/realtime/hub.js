import { WebSocketServer, WebSocket } from "ws";
import { prisma } from "../db.js";
import { toBallMessage } from "../lib/ball.js";

// Every connected fan. Each entry: { ws, matchId, lastSeq, replaying, queue }
const clients = new Set();
const knownMatches = new Set();

const MAX_REPLAY = 2000;
const MAX_BUFFERED_BYTES = 1024 * 1024;
const HEARTBEAT_MS = 30000;

export function registerMatch(matchId) {
  knownMatches.add(matchId);
}

export function clientCount() {
  return clients.size;
}

function send(client, data) {
  if (client.ws.readyState !== WebSocket.OPEN) return;
  // A client that cannot keep up is dropped, so it never slows the others down.
  if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
    client.ws.terminate();
    return;
  }
  client.ws.send(data);
}

// Sends one message to one client. A ball is skipped if the client already has that seq.
function deliver(client, message, data) {
  if (message.type === "ball") {
    if (client.lastSeq !== null && message.seq <= client.lastSeq) return;
    client.lastSeq = message.seq;
  }
  send(client, data);
}

// Sends a message to every fan watching this match.
export function broadcast(matchId, message) {
  const data = JSON.stringify(message);
  for (const client of clients) {
    if (client.matchId !== matchId) continue;
    if (client.replaying) {
      // Live messages wait here until the missed balls have been sent.
      client.queue.push({ message, data });
    } else {
      deliver(client, message, data);
    }
  }
}

async function onConnection(ws, url) {
  const matchId = url.searchParams.get("matchId") || "demo";
  if (!knownMatches.has(matchId)) {
    ws.close(1008, "Unknown match");
    return;
  }

  const sinceParam = url.searchParams.get("since");
  const since = sinceParam === null ? NaN : Number(sinceParam);
  const wantsReplay = Number.isInteger(since) && since >= 0;

  const client = {
    ws,
    matchId,
    lastSeq: wantsReplay ? since : null,
    replaying: wantsReplay,
    queue: [],
  };
  clients.add(client);

  ws.isAlive = true;
  ws.on("pong", () => {
    ws.isAlive = true;
  });
  ws.on("close", () => clients.delete(client));
  ws.on("error", () => clients.delete(client));

  if (!wantsReplay) return;

  // Reconnect: first send every ball the client missed, in order, straight from the database.
  try {
    const missed = await prisma.ball.findMany({
      where: { matchId, seq: { gt: since } },
      orderBy: { seq: "asc" },
      take: MAX_REPLAY,
    });
    for (const row of missed) {
      const message = toBallMessage(row);
      deliver(client, message, JSON.stringify(message));
    }
  } catch (err) {
    console.error("Replay failed:", err.message);
  }

  // Then send whatever arrived live while the replay was running.
  for (const { message, data } of client.queue) {
    deliver(client, message, data);
  }
  client.queue = [];
  client.replaying = false;
}

// Attaches the WebSocket hub to the HTTP server on the path /ws.
export function attachHub(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, url));
  });

  // Connections that stop answering pings are closed.
  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.ws.isAlive) {
        client.ws.terminate();
        clients.delete(client);
        continue;
      }
      client.ws.isAlive = false;
      client.ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return wss;
}
