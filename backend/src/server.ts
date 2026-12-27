import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { ZodError } from 'zod';
import authRoutes from './routes/authRoutes';
import masterRoutes from './routes/masterRoutes';
import transactionRoutes from './routes/transactionRoutes';
import reportRoutes from './routes/reportRoutes';
import aiRoutes from './routes/aiRoutes';
import { requireAuth } from './middleware/authMiddleware';
import { getBrandConfig } from './utils/brand';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const brand = getBrandConfig();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: `${brand.companyName} ERP API`, timestamp: new Date().toISOString() });
});

app.use('/api', authRoutes);
app.use('/api', requireAuth, masterRoutes);
app.use('/api', requireAuth, transactionRoutes);
app.use('/api', requireAuth, reportRoutes);
app.use('/api', requireAuth, aiRoutes);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.errors.map((e) => `${e.path.join('.')}: ${e.message}`),
    });
    return;
  }

  const message = err instanceof Error ? err.message : 'Unexpected server error';
  const status = message.toLowerCase().includes('unique constraint') ? 409 : 400;
  res.status(status).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`${brand.companyName} API listening on http://localhost:${PORT}`);
});
