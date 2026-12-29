import { Router } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import {
  getAvailableAssistantMonths,
  processAiChatQuery,
} from '../services/aiAssistantService';

const router = Router();

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Please type or speak a question.'),
  language: z.enum(['auto', 'en', 'ml']).optional().default('auto'),
  month: z.string().optional(),
});

router.get('/ai/months', async (req, res, next) => {
  try {
    const { userId, role } = (req as AuthenticatedRequest).user!;
    const months = await getAvailableAssistantMonths(userId, role);
    res.json(months);
  } catch (err) {
    next(err);
  }
});

router.post('/ai/chat', async (req, res, next) => {
  try {
    const { userId, role } = (req as AuthenticatedRequest).user!;
    const parsed = chatSchema.parse(req.body);
    const result = await processAiChatQuery(
      userId,
      parsed.message,
      parsed.language,
      parsed.month,
      role
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
