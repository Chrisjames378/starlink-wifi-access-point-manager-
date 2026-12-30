import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function hasValidAdminToken(authorizationHeader: string | undefined, configuredToken: string | undefined): boolean {
  if (!configuredToken || configuredToken.length < 32) return false;
  const parts = (authorizationHeader ?? '').trim().split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1] || parts[1].trim() !== parts[1]) return false;
  const supplied = Buffer.from(parts[1], 'utf8');
  const expected = Buffer.from(configuredToken, 'utf8');
  if (supplied.length !== expected.length) return false;
  return timingSafeEqual(supplied, expected);
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const configuredToken = process.env.ADMIN_API_TOKEN;
  if (!configuredToken || configuredToken.length < 32) {
    res.status(503).json({ error: 'Privileged API is disabled: ADMIN_API_TOKEN is not securely configured.' });
    return;
  }
  if (!hasValidAdminToken(req.get('authorization'), configuredToken)) {
    res.status(401).json({ error: 'A valid server-side administrator credential is required.' });
    return;
  }
  next();
}