import { z } from 'zod';

const envSchema = z.object({
  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_NAME: z.string().min(1).default('ragemp'),
  DB_USER: z.string().min(1).default('ragemp'),
  DB_PASSWORD: z.string().default('ragemp'),
  TEST_DB_NAME: z.string().min(1).default('ragemp_test'),
  AMQP_URL: z.string().url().optional().or(z.literal('')),
  JWT_SECRET: z.string().min(32).default('dev-only-secret-change-me-32-chars-min'),
  JWT_TTL_SECONDS: z.coerce.number().int().positive().default(43200),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Number of reverse-proxy hops to trust for req.ip / X-Forwarded-For; 0 = direct connection.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  // How long the ledger reconciliation result is reused by the economy dashboard; 0 disables the cache.
  ECONOMY_RECONCILE_CACHE_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
  ANOMALY_INCOME_THRESHOLD: z.coerce.number().int().positive().default(100000),
});

export type AppConfig = z.infer<typeof envSchema>;

export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const normalized = { ...env };
  if (normalized.AMQP_URL === '') delete normalized.AMQP_URL;
  const config = envSchema.parse(normalized);
  if (config.NODE_ENV === 'production' && isPlaceholderSecret(normalized.JWT_SECRET)) {
    throw new Error('JWT_SECRET must be set to a unique value when NODE_ENV=production');
  }
  return config;
}

function isPlaceholderSecret(secret: string | undefined): boolean {
  return !secret || /change-this|dev-only|change-me/i.test(secret);
}
