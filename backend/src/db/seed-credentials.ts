import { randomBytes } from 'node:crypto';

export interface SeedCredentials {
  login: string;
  password: string;
  level: number;
  generated: boolean;
}

/** No hardcoded default password: a missing SEED_ADMIN_PASSWORD yields a random one printed once. */
export function resolveSeedCredentials(
  env: Record<string, string | undefined>,
  random: () => string = () => randomBytes(12).toString('base64url'),
): SeedCredentials {
  const level = Number(env.SEED_ADMIN_LEVEL ?? '3');
  if (!Number.isInteger(level) || level < 1 || level > 3) {
    throw new Error('SEED_ADMIN_LEVEL must be 1, 2 or 3');
  }
  const provided = env.SEED_ADMIN_PASSWORD;
  if (provided !== undefined && provided.length < 10) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 10 characters');
  }
  return {
    login: env.SEED_ADMIN_LOGIN ?? 'admin',
    password: provided ?? random(),
    level,
    generated: provided === undefined,
  };
}
