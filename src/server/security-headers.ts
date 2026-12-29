import type { NextFunction, Request, Response } from 'express';

/**
 * Baseline browser security headers for SkyLink's dashboard and API.
 * HSTS is intentionally managed by the HTTPS edge until proxy trust is
 * explicitly configured for the deployment environment.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  next();
}
