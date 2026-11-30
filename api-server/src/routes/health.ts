import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { describeDbTarget } from "../lib/db-target";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json({
    ...data,
    // Which build is serving, and which database it is configured for
    // (user/host only, never the password). Helps verify deploy config.
    build: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    deployment: process.env.VERCEL_URL ?? null,
    db: describeDbTarget(process.env.DATABASE_URL),
  });
});

export default router;
