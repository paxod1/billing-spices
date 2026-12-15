import { Router } from 'express';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import {
  getDashboardSummary,
  getJournalEntries,
  getProfitAndLoss,
  getTrialBalance,
} from '../services/reportService';

const router = Router();

function getUserId(req: unknown): number {
  return (req as AuthenticatedRequest).user!.userId;
}

router.get('/dashboard', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const data = await getDashboardSummary(userId);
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
    const data = await getJournalEntries(userId, { referenceType, startDate, endDate, search });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/reports/trial-balance', async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const data = await getTrialBalance(userId);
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
    const data = await getProfitAndLoss(userId, startDate, endDate);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
