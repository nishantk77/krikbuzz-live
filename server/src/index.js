import http from "node:http";
import app from "./app.js";
import { attachHub } from "./realtime/hub.js";
import { bootstrap } from "./bootstrap.js";
import { startSimulator } from "./sim/simulator.js";

const PORT = process.env.PORT || 3000;

if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET is not set. Check the .env file.");
  process.exit(1);
}

// One HTTP server carries both the REST API and the WebSocket hub.
const server = http.createServer(app);
attachHub(server);

// If the database is not reachable yet, keep trying. The health route still answers.
async function startMatch() {
  try {
    await bootstrap();
    const status = await startSimulator();
    console.log(`Simulator is running: cycle ${status.cycle}, seq ${status.seq}`);
  } catch (err) {
    console.error("Could not start the match, retrying in 10 seconds:", err.message);
    setTimeout(startMatch, 10000);
  }
}

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  startMatch();
});
