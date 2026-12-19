import dotenv from 'dotenv';

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';
const isProd = nodeEnv === 'production';
const port = Number(process.env.PORT) || 5000;

if (isProd && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

const num = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/** Central, typed access to configuration. Read once at startup. */
export const env = {
  nodeEnv,
  isTest,
  isProd,
  port,
  appUrl: (process.env.APP_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/eventful',
  redisUrl: process.env.REDIS_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  paystack: {
    secretKey: process.env.PAYSTACK_SECRET_KEY || '',
    baseUrl: 'https://api.paystack.co',
    callbackUrl: process.env.PAYSTACK_CALLBACK_URL || '',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: num(process.env.SMTP_PORT, 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'Eventful <no-reply@eventful.app>',
  },
  reminderCron: process.env.REMINDER_CRON || '* * * * *',
  rateLimit: {
    windowMs: num(process.env.RATE_LIMIT_WINDOW_MINUTES, 15) * 60 * 1000,
    // Tests fire many requests from one IP, so limits are effectively disabled there
    // (the limiter itself has its own dedicated test).
    max: isTest ? 100000 : num(process.env.RATE_LIMIT_MAX, 300),
    authMax: isTest ? 100000 : num(process.env.AUTH_RATE_LIMIT_MAX, 20),
  },
};
