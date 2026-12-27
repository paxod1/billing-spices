import { Router } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import { processAiChatQuery } from '../services/aiAssistantService';

const router = Router();

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Please type or speak a question.'),
  language: z.enum(['auto', 'en', 'ml']).optional().default('auto'),
});

router.post('/ai/chat', async (req, res, next) => {
  try {
    const userId = (req as AuthenticatedRequest).user!.userId;
    const parsed = chatSchema.parse(req.body);
    const result = await processAiChatQuery(userId, parsed.message, parsed.language);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
