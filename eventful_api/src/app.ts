import path from 'path';
import cors from 'cors';
import express, { Request, Response } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { openApiSpec } from './docs/openapi';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { apiLimiter } from './middleware/rateLimit';
import { Event } from './models/Event';
import { router } from './routes';
import { notFound } from './utils/AppError';
import { objectId } from './utils/validators';
import { renderEventPage } from './views/eventPage';

export const app = express();

// Behind Render/Heroku-style proxies, so rate limiting sees the real client IP.
app.set('trust proxy', 1);

// CSP is off because the docs UI and the share page use small inline scripts.
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(
  express.json({
    limit: '100kb',
    // Keep the raw bytes: Paystack webhook signatures are computed over them.
    verify: (req, _res, buf) => {
      (req as Request).rawBody = buf;
    },
  }),
);
if (!env.isTest) app.use(morgan(env.isProd ? 'combined' : 'dev'));

app.get('/api', (_req, res) => {
  res.json({ name: 'Eventful API', home: '/', docs: '/api/docs', scanner: '/scanner', health: '/api/health' });
});

// Static pages: the landing page and reviewer walkthrough (public/index.html) and the gate
// scanner (public/scanner.html), plus the QR decoder the scanner uses.
// public/ sits next to src/ and dist/, so this path works in development and production.
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
app.get('/vendor/jsQR.js', (_req, res) => {
  res.sendFile(require.resolve('jsqr/dist/jsQR.js'));
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
});

app.use(
  '/api/docs',
  swaggerUi.serve,
  swaggerUi.setup(openApiSpec, {
    customSiteTitle: 'Eventful API docs',
    // deepLinking lets the landing page link straight to a section, e.g. /api/docs#/Analytics;
    // persistAuthorization keeps the pasted token across page reloads during the walkthrough.
    swaggerOptions: { deepLinking: true, persistAuthorization: true },
  }),
);
app.get('/api/docs.json', (_req, res) => {
  res.json(openApiSpec);
});

// Public, shareable event page (the URL that share links point to).
app.get('/events/:id', async (req: Request, res: Response) => {
  const event = await Event.findById(objectId.parse(req.params.id)).lean();
  if (!event) throw notFound('Event not found');
  res.type('html').send(renderEventPage(event));
});

app.use('/api', apiLimiter, router);

app.use(notFoundHandler);
app.use(errorHandler);
