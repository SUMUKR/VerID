import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { revokeShareToken } from "../../services/shareService.js";

export const shareRouter = Router();

shareRouter.use(requireAuth, requireRole("user"));

shareRouter.post("/:tokenId/revoke", async (req, res, next) => {
  try {
    const result = await revokeShareToken({
      tokenId: String(req.params.tokenId),
      userId: req.user!.sub,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});
