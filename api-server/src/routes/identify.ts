import { Router, type IRouter } from "express";
import rateLimit from "express-rate-limit";
import { identifyProduct, IdentifyError } from "../services/identify.service";

const MAX_IMAGE_CHARS = 1_500_000;
const MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type MimeType = (typeof MIME_TYPES)[number];
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function createIdentifyRouter(deps: { identify?: typeof identifyProduct } = {}): IRouter {
  const identify = deps.identify ?? identifyProduct;
  const router: IRouter = Router();

  // Created per router instance so each instance has its own counters.
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: "too_many_requests" });
    },
  });

  router.post("/products/identify", limiter, async (req, res) => {
    try {
      const { image, mimeType } = (req.body ?? {}) as { image?: unknown; mimeType?: unknown };

      if (typeof image === "string" && image.length > MAX_IMAGE_CHARS) {
        return res.status(413).json({ error: "image_too_large" });
      }
      if (
        typeof image !== "string" ||
        image.length === 0 ||
        !BASE64.test(image) ||
        typeof mimeType !== "string" ||
        !(MIME_TYPES as readonly string[]).includes(mimeType)
      ) {
        return res.status(400).json({ error: "invalid_image" });
      }

      const product = await identify({ base64: image, mimeType: mimeType as MimeType });
      return res.status(200).json(product);
    } catch (err) {
      const kind = err instanceof IdentifyError ? err.kind : "unexpected";
      req.log?.error({ kind }, "Product identification failed");
      if (err instanceof IdentifyError && (err.kind === "not_configured" || err.kind === "quota")) {
        return res.status(503).json({ error: "identify_unavailable" });
      }
      return res.status(502).json({ error: "identify_failed" });
    }
  });

  return router;
}

export default createIdentifyRouter();
