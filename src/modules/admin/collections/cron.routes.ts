import { timingSafeEqual } from "node:crypto";
import { Router } from "express";

import { logger } from "../../../core/logger/logger.js";
import { maybeRunAutoCollection } from "./autoCollect.js";

// Vercel Cron entry (vercel.json "crons"): on Vercel a function can't keep a timer running,
// so Vercel calls this once a day instead. On an always-on server src/index.ts runs the same
// check on a timer. Either way each day's run is claimed once (autoCollect.ts), so an extra
// call never collects twice.
//
// Vercel sends "Authorization: Bearer <CRON_SECRET>" when the project has a CRON_SECRET
// environment variable. Without one set, nothing runs: the endpoint must not be public.
export const cronRoutes = Router();

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

cronRoutes.get("/daily", async (req, res) => {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) {
    logger.warn("cron_secret_missing: set CRON_SECRET in the Vercel project for the daily collection to run");
    return res.status(503).json({ success: false, error: { code: "CRON_NOT_CONFIGURED", message: "CRON_SECRET is not set" } });
  }
  if (!same(req.get("authorization") ?? "", `Bearer ${secret}`)) {
    return res.status(401).json({ success: false, error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
  }
  try {
    const result = await maybeRunAutoCollection();
    logger.info({ ran: result.ran }, "cron_daily_done");
    res.status(200).json({ success: true, result });
  } catch (err) {
    logger.error({ err: (err as Error).message }, "cron_daily_failed");
    res.status(500).json({ success: false, error: { code: "CRON_FAILED", message: (err as Error).message } });
  }
});
