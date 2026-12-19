import express from "express";
import { config } from "./config.js";
import { getPool } from "./db.js";
import { errorHandler, notFound } from "./middleware.js";
import achievementRoutes from "./routes/achievements.js";
import authRoutes from "./routes/auth.js";
import gameRoutes from "./routes/games.js";
import userRoutes from "./routes/users.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  if (config.trustProxy) app.set("trust proxy", config.trustProxy);
  app.use((_req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", async (_req, res, next) => {
    try {
      await getPool().query("SELECT 1");
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/games", gameRoutes);
  app.use("/api/achievements", achievementRoutes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
