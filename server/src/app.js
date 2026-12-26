import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.js";
import matchRoutes from "./routes/matches.js";
import { requireAuth, requireAdmin } from "./middleware/auth.js";
import { llmStatus } from "./ai/llm.js";
import { simulatorStatus } from "./sim/simulator.js";
import { clientCount } from "./realtime/hub.js";
import { sendError } from "./lib/errors.js";

const app = express();

app.disable("x-powered-by");
// The app runs behind the hosting proxy, so the real client address is in X-Forwarded-For.
app.set("trust proxy", 1);
app.use(cors());
app.use(express.json({ limit: "10kb" }));

app.get("/", (req, res) => {
  res.send("Krikbuzz Live: server is running");
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);

app.use("/api/matches", matchRoutes);

// Admin only: shows what the server is doing, without opening the hosting logs.
app.get("/api/admin/status", requireAuth, requireAdmin, (req, res) => {
  res.json({ simulator: simulatorStatus(), connectedFans: clientCount(), llm: llmStatus() });
});

app.use((req, res) => {
  sendError(res, 404, "NOT_FOUND", "Route not found");
});

// Any error that was not handled above ends up here.
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return sendError(res, 400, "INVALID_JSON", "Body is not valid JSON");
  }
  console.error(err);
  sendError(res, 500, "INTERNAL_ERROR", "Something went wrong");
});

export default app;
