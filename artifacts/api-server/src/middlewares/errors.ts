import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

import { BybitError } from "../lib/bybitClient.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = "REQUEST_REJECTED",
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

export function notFound(req: Request, res: Response): void {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}`, requestId: res.locals.requestId },
  });
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const requestId = res.locals.requestId as string | undefined;
  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        issues: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
        requestId,
      },
    });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message, requestId } });
    return;
  }
  if (error instanceof RangeError) {
    res.status(400).json({ error: { code: "INVALID_RANGE", message: error.message, requestId } });
    return;
  }
  if (error instanceof SyntaxError && "body" in error) {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "Request body is not valid JSON", requestId } });
    return;
  }
  if (error instanceof BybitError) {
    console.error(`[${requestId}] Bybit failure`, { code: error.code, message: error.message });
    res.status(502).json({
      error: { code: "MARKET_DATA_UNAVAILABLE", message: "Validated exchange data is currently unavailable", requestId },
    });
    return;
  }
  console.error(`[${requestId}] Unhandled error`, error);
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "The server could not complete the request", requestId },
  });
}
