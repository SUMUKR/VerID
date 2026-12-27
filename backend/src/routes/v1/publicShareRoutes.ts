import { Router } from "express";
import { rateLimit } from "../../middleware/rateLimit.js";
import { resolvePublicShareToken } from "../../services/shareService.js";

export const publicShareRouter = Router();

const publicLimiter = rateLimit({
  keyPrefix: "pubshare",
  maxRequests: 60,
  windowSeconds: 60,
});

publicShareRouter.get("/:token", publicLimiter, async (req, res, next) => {
  try {
    const result = await resolvePublicShareToken(String(req.params.token));
    res.json(result);
  } catch (err) {
    next(err);
  }
});
