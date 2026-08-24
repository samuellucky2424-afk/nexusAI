import { randomUUID } from "node:crypto";

import type { NextFunction, Request, Response } from "express";

import { safeTokenEquals } from "../lib/bybitClient.js";

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const requestId = req.header("x-request-id")?.slice(0, 80) || randomUUID();
  res.locals.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("content-security-policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader("cache-control", "no-store");
  next();
}

export function rateLimit(options: { windowMs: number; maximum: number; namespace: string }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const identity = req.ip || req.socket.remoteAddress || "unknown";
    const key = `${options.namespace}:${identity}`;
    const current = buckets.get(key);
    const bucket = !current || current.resetAt <= now
      ? { count: 0, resetAt: now + options.windowMs }
      : current;
    bucket.count += 1;
    buckets.set(key, bucket);
    res.setHeader("ratelimit-limit", String(options.maximum));
    res.setHeader("ratelimit-remaining", String(Math.max(0, options.maximum - bucket.count)));
    res.setHeader("ratelimit-reset", String(Math.ceil(bucket.resetAt / 1_000)));
    if (bucket.count > options.maximum) {
      res.status(429).json({
        error: { code: "RATE_LIMITED", message: "Too many requests", requestId: res.locals.requestId },
      });
      return;
    }
    if (buckets.size > 10_000) {
      for (const [bucketKey, value] of buckets) if (value.resetAt <= now) buckets.delete(bucketKey);
    }
    next();
  };
}

export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  const expected = process.env.NEXUS_API_KEY;
  if (!expected) {
    res.status(503).json({
      error: { code: "AUTH_NOT_CONFIGURED", message: "Administrative API access is not configured", requestId: res.locals.requestId },
    });
    return;
  }
  const supplied = req.header("x-nexus-api-key") ?? "";
  if (!supplied || !safeTokenEquals(expected, supplied)) {
    res.status(401).json({
      error: { code: "UNAUTHORIZED", message: "A valid API key is required", requestId: res.locals.requestId },
    });
    return;
  }
  next();
}

