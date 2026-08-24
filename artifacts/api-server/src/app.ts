import cors from "cors";
import express, { type Express } from "express";

import router from "./routes/index.js";
import { errorHandler, HttpError, notFound } from "./middlewares/errors.js";
import { rateLimit, requestContext } from "./middlewares/security.js";

const app: Express = express();

if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);

const configuredOrigins = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const developmentOrigins = process.env.NODE_ENV === "production"
  ? []
  : ["http://localhost:5173", "http://127.0.0.1:5173"];
const allowedOrigins = new Set([...configuredOrigins, ...developmentOrigins]);

app.disable("x-powered-by");
app.use(requestContext);
app.use(cors({
  credentials: false,
  methods: ["GET", "POST", "PUT", "OPTIONS"],
  allowedHeaders: ["content-type", "x-nexus-api-key", "x-request-id"],
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new HttpError(403, "Origin is not allowed by CORS policy", "CORS_FORBIDDEN"));
  },
}));
app.use(express.json({ limit: "64kb", strict: true }));
app.use(rateLimit({ windowMs: 60_000, maximum: 120, namespace: "global" }));

app.use("/api", router);
app.use(notFound);
app.use(errorHandler);

export default app;
