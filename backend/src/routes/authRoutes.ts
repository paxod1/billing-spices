import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  hashPassword,
  SESSION_COOKIE_NAME,
  signToken,
  verifyPassword,
} from '../utils/auth';
import { getBrandConfig } from '../utils/brand';
import { ensureUserWorkspace } from '../utils/workspace';
import { AuthenticatedRequest, requireAuth } from '../middleware/authMiddleware';

const router = Router();

router.get('/brand', async (_req, res) => {
  const brand = getBrandConfig();
  try {
    const setting = await prisma.companySetting.findFirst({
      orderBy: { id: 'asc' },
      select: { companyName: true, tagline: true, address: true },
    });
    res.json({
      companyName: setting?.companyName || brand.companyName,
      tagline: setting?.tagline || brand.tagline,
      subTagline: brand.subTagline,
      address: setting?.address || brand.address,
    });
  } catch {
    res.json(brand);
  }
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const schema = z.object({
      username: z.string().optional(),
      password: z.string().min(1, 'Password is required'),
    });
    const { username, password } = schema.parse(req.body);

    let user = null;
    if (username && username.trim()) {
      const candidate = await prisma.user.findUnique({
        where: { username: username.trim().toLowerCase() },
      });
      if (candidate && verifyPassword(password, candidate.passwordHash)) {
        user = candidate;
      }
    } else {
      const users = await prisma.user.findMany({ orderBy: { id: 'asc' } });
      user = users.find((u) => verifyPassword(password, u.passwordHash)) || null;
    }

    if (!user) {
      res.status(401).json({
        error:
          username && username.trim()
            ? 'Invalid username or password.'
            : 'Invalid password. Please check your password and try again.',
      });
      return;
    }

    await ensureUserWorkspace(user.id);

    const token = signToken({
      userId: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
    });

    // Session-only cookie (no maxAge) so browser exit does not persist login
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    });

    res.json({
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
      },
      token,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/auth/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
  res.json({ ok: true });
});

router.get('/auth/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { id: true, username: true, name: true, role: true },
    });
    if (!user) {
      res.status(401).json({ error: 'Session user no longer exists.' });
      return;
    }
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

router.post('/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(4, 'New password must be at least 4 characters'),
    });
    const { currentPassword, newPassword } = schema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: req.user!.userId } });
    if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    // Keep passwords unique across workspace accounts so password-only login always routes unambiguously
    const otherUsers = await prisma.user.findMany({
      where: { id: { not: user.id } },
      select: { id: true, passwordHash: true },
    });
    if (otherUsers.some((other) => verifyPassword(newPassword, other.passwordHash))) {
      res.status(400).json({
        error:
          'This password is already used by the other workspace account. Please choose a different password.',
      });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: hashPassword(newPassword) },
    });

    const roleLabel = user.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin';
    res.json({ ok: true, message: `${roleLabel} password updated successfully.` });
  } catch (err) {
    next(err);
  }
});

export default router;
