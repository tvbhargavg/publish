import { Router, type Request, type Response } from "express";
import { getPublicConfig } from "../utils/present.js";

export function createConfigRouter(): Router {
  const router = Router();
  router.get("/config", (_req: Request, res: Response) => {
    res.json(getPublicConfig());
  });
  return router;
}
