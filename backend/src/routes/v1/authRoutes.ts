import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import {
  changePassword,
  enable2FA,
  getUserProfile,
  loginUser,
  registerUser,
  setup2FA,
} from "../../services/authService.js";

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  password: z.string().min(8).max(128),
  consentAccepted: z.boolean(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
});

const authLimiter = rateLimit({
  keyPrefix: "auth",
  maxRequests: 30,
  windowSeconds: 60,
});

authRouter.post("/register", authLimiter, async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const result = await registerUser({
      ...body,
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post("/login", authLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const result = await loginUser({
      ...body,
      ipAddress: req.ip,
    });
    if (result.requires2FA) {
      res.status(200).json({ requires2FA: true });
      return;
    }
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await getUserProfile(req.user!.sub);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/2fa/setup", requireAuth, async (req, res, next) => {
  try {
    const data = await setup2FA(req.user!.sub, req.user!.email);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

authRouter.post("/2fa/enable", requireAuth, async (req, res, next) => {
  try {
    const { code } = z.object({ code: z.string().min(6).max(8) }).parse(req.body);
    const data = await enable2FA(req.user!.sub, code, req.ip);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

authRouter.post("/change-password", requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8).max(128),
      })
      .parse(req.body);

    const data = await changePassword({
      userId: req.user!.sub,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      ipAddress: req.ip,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});
