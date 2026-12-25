import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.js";
import { requireAuth, requireAdmin } from "./middleware/auth.js";
import { sendError } from "./lib/errors.js";

const app = express();

app.disable("x-powered-by");
app.use(cors());
app.use(express.json({ limit: "10kb" }));

app.get("/", (req, res) => {
  res.send("Krikbuzz Live: server is running");
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);

app.post("/api/matches/:id/simulate", requireAuth, requireAdmin, (req, res) => {
  res.json({ status: "running", matchId: req.params.id });
});

app.use((req, res) => {
  sendError(res, 404, "NOT_FOUND", "Route not found");
});

app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return sendError(res, 400, "INVALID_JSON", "Body is not valid JSON");
  }
  console.error(err);
  sendError(res, 500, "INTERNAL_ERROR", "Something went wrong");
});

export default app;

// For now this only shows the role check. It will be connected to the simulator later.
// Any error that was not handled above ends up here.