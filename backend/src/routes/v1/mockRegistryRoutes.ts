import { Router } from "express";
import {
  checkMockRegistry,
  listMockRegistrySampleIds,
} from "../../services/mockRegistryService.js";

export const mockRegistryRouter = Router();

mockRegistryRouter.get("/samples", (_req, res) => {
  res.json({
    simulated: true,
    notice: "Simulated mock issuer registry for sample document testing.",
    records: listMockRegistrySampleIds(),
  });
});

mockRegistryRouter.get("/:docId", (req, res) => {
  const result = checkMockRegistry({
    docId: String(req.params.docId),
    fullName: req.query.fullName ? String(req.query.fullName) : undefined,
    dob: req.query.dob ? String(req.query.dob) : undefined,
  });
  res.json(result);
});
