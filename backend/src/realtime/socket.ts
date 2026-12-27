import http from "node:http";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { Redis } from "ioredis";
import { env } from "../config/env.js";
import { AuthPayload } from "../middleware/auth.js";
import { logger } from "../utils/logger.js";

export const EVENT_CHANNEL = "verid:doc-events";

export function attachSocketServer(httpServer: http.Server): Server {
  const io = new Server(httpServer, {
    cors: { origin: env.corsOrigin, credentials: true },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) {
      return next(new Error("Missing auth token"));
    }
    try {
      const user = jwt.verify(token, env.jwtSecret) as AuthPayload;
      socket.data.user = user;
      next();
    } catch {
      next(new Error("Invalid auth token"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user as AuthPayload;
    void socket.join(`user:${user.sub}`);

    socket.on("subscribe:document", (docId: string) => {
      if (typeof docId === "string" && docId.length <= 64) {
        void socket.join(`doc:${docId}`);
      }
    });
  });

  // Subscribe to worker events over Redis Pub/Sub
  const sub = new Redis(env.redisUrl);
  sub.subscribe(EVENT_CHANNEL).catch((err) => {
    logger.warn("Failed to subscribe to Redis event channel", {
      error: err.message,
    });
  });

  sub.on("message", (_channel, raw) => {
    try {
      const evt = JSON.parse(raw) as {
        userId: string;
        documentId: string;
        type: string;
        payload: Record<string, unknown>;
      };
      io.to(`user:${evt.userId}`)
        .to(`doc:${evt.documentId}`)
        .emit("verification:update", evt);
    } catch (err) {
      logger.warn("Malformed Redis pubsub event", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return io;
}
