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
  ANOMALY_INCOME_THRESHOLD: z.coerce.number().int().positive().default(100000),
});

export type AppConfig = z.infer<typeof envSchema>;

export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const normalized = { ...env };
  if (normalized.AMQP_URL === '') delete normalized.AMQP_URL;
  return envSchema.parse(normalized);
}
