import express from 'express';
import { parseCookie, SESSION_COOKIE_NAME, SessionPayload, verifyToken } from '../utils/auth';

export interface AuthenticatedRequest extends express.Request {
  user?: SessionPayload;
}

export function extractSession(req: express.Request): SessionPayload | null {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }
  if (!token) {
    token = parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
  }
  if (!token) return null;
  return verifyToken(token);
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const session = extractSession(req);
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please log in as Admin.' });
    return;
  }
  req.user = session;
  next();
}
