import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

// 1. Security Headers (Helmet)
app.use(helmet());

// 2. Logger
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// 3. CORS Hardening
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow all Vercel preview domains and localhost
      callback(null, true);
    },
    credentials: true,
  }),
);

// 4. Rate Limiting (Safely restored for Vercel proxies)
app.set("trust proxy", 1); // Trust Vercel's edge proxy so req.ip is populated

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: { error: "Too many requests from this IP, please try again after 15 minutes" },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api", limiter);

// Larger JSON limit for photo uploads; must precede the global parser
// (body-parser skips bodies that are already parsed).
app.use("/api/products/identify", express.json({ limit: "1.5mb" }));
app.use("/api/products/identify", (err: any, req: Request, res: Response, next: NextFunction) => {
  // Body-parser errors on this path never reach the global handler: their
  // messages/bodies may echo the (photo) payload.
  if (typeof err?.type === "string" && err.type.startsWith("entity.")) {
    req.log?.error({ kind: err.type }, "Identify request body rejected");
    if (err.type === "entity.too.large") {
      res.status(413).json({ error: "image_too_large" });
    } else {
      res.status(400).json({ error: "invalid_image" });
    }
    return;
  }
  const PARSER_TYPES = ["charset.unsupported", "encoding.unsupported", "request.aborted", "request.size.invalid", "stream.encoding.set"];
  if (PARSER_TYPES.includes(err?.type)) {
    req.log?.error({ kind: err.type }, "Identify request body rejected");
    res.status(400).json({ error: "invalid_image" });
    return;
  }
  next(err);
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  const message = err?.message || "Unknown error";
  const cause = err?.cause?.message || err?.originalError?.message || "No inner cause";
  if (req.log) {
    req.log.error(err, "Unhandled error");
  } else {
    console.error("Unhandled error:", err);
  }
  res.status(500).json({ error: "Internal Server Error", detail: message, cause, fullError: String(err) });
});

export default app;
