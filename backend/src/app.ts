import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import { ZodError } from "zod";
import { env } from "./config/env.js";
import { pool } from "./db/pool.js";
import { redis } from "./db/redis.js";
import { authRouter } from "./routes/v1/authRoutes.js";
import { adminRouter } from "./routes/v1/adminRoutes.js";
import { documentRouter } from "./routes/v1/documentRoutes.js";
import { shareRouter } from "./routes/v1/shareRoutes.js";
import { publicShareRouter } from "./routes/v1/publicShareRoutes.js";
import { mockRegistryRouter } from "./routes/v1/mockRegistryRoutes.js";
import { lockerRouter } from "./routes/v1/lockerRoutes.js";
import { logger } from "./utils/logger.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.corsOrigin, credentials: true }));
  app.use(express.json({ limit: "2mb" }));

  app.get("/health", async (_req, res) => {
    let dbOk = false;
    let redisOk = false;
    try {
      await pool.query("SELECT 1");
      dbOk = true;
    } catch {
      dbOk = false;
    }
    try {
      await redis.ping();
      redisOk = true;
    } catch {
      redisOk = false;
    }

    const healthy = dbOk;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "degraded",
      service: "verid-backend",
      version: "v1",
      dependencies: { postgres: dbOk, redis: redisOk },
    });
  });

  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/admin", adminRouter);
  app.use("/api/v1/documents", documentRouter);
  app.use("/api/v1/shares", shareRouter);
  app.use("/api/v1/public/share", publicShareRouter);
  app.use("/api/v1/mock-registry", mockRegistryRouter);
  app.use("/api/v1/locker", lockerRouter);

  // Global error handler
  app.use(
    (
      err: Error & { statusCode?: number },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (err instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: err.errors.map((e) => `${e.path.join(".")}: ${e.message}`),
        });
        return;
      }

      const status = err.statusCode ?? 500;
      if (status >= 500) {
        logger.error("Unhandled API error", { error: err.message });
      }
      res.status(status).json({
        error: status >= 500 ? "Internal server error" : err.message,
      });
    }
  );

  return app;
}
