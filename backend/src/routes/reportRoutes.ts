import { Router } from 'express';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import {
  getDashboardSummary,
  getJournalEntries,
  getProfitAndLoss,
  getTrialBalance,
} from '../services/reportService';
import {
  getSuperAdminDashboardSummary,
  getSuperAdminJournalEntries,
  getSuperAdminProfitAndLoss,
  getSuperAdminTrialBalance,
} from '../services/superAdminViewService';

const router = Router();

function getUserId(req: unknown): number {
  return (req as AuthenticatedRequest).user!.userId;
}

function isSuperAdmin(req: unknown): boolean {
  return (req as AuthenticatedRequest).user!.role === 'SUPER_ADMIN';
}

router.get('/dashboard', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const data = isSuperAdmin(req)
      ? await getSuperAdminDashboardSummary(userId)
      : await getDashboardSummary(userId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/reports/journal', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const referenceType = typeof req.query.referenceType === 'string' ? req.query.referenceType : undefined;
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const data = isSuperAdmin(req)
      ? await getSuperAdminJournalEntries(userId, { referenceType, startDate, endDate, search })
      : await getJournalEntries(userId, { referenceType, startDate, endDate, search });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/reports/trial-balance', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const data = isSuperAdmin(req)
      ? await getSuperAdminTrialBalance(userId)
      : await getTrialBalance(userId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/reports/pnl', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
    const data = isSuperAdmin(req)
      ? await getSuperAdminProfitAndLoss(userId, startDate, endDate)
      : await getProfitAndLoss(userId, startDate, endDate);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
