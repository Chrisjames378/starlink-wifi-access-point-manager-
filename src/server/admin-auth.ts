import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function hasValidAdminToken(authorizationHeader: string | undefined, configuredToken: string | undefined): boolean {
  if (!configuredToken || configuredToken.length < 32) return false;
  const match = /^Bearer ([^\\s]+)$/i.exec(authorizationHeader ?? '');
  if (!match) return false;
  const supplied = Buffer.from(match[1], 'utf8');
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