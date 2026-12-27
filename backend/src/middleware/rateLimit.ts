import { Request, Response, NextFunction } from "express";
import { redis } from "../db/redis.js";

/**
 * Redis-backed fixed-window rate limiter.
 * Falls back gracefully (allows request) if Redis is unreachable in dev.
 */
export function rateLimit(options: {
  keyPrefix: string;
  maxRequests: number;
  windowSeconds: number;
}) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `rl:${options.keyPrefix}:${ip}`;
    try {
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, options.windowSeconds);
      }
      if (count > options.maxRequests) {
        res.status(429).json({
          error: "Too many requests. Please try again later.",
        });
        return;
      }
    } catch {
      // Allow traffic if Redis is unavailable during local unit testing
    }
    next();
  };
}
