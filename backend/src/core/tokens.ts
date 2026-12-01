export const TOKENS = {
  CONFIG: Symbol('CONFIG'),
  DB: Symbol('DB'),
  PUBLISHER: Symbol('PUBLISHER'),
  AUTH_REPO: Symbol('AUTH_REPO'),
  PLAYERS_REPO: Symbol('PLAYERS_REPO'),
  MODERATION_REPO: Symbol('MODERATION_REPO'),
  ECONOMY_REPO: Symbol('ECONOMY_REPO'),
  AUDIT_REPO: Symbol('AUDIT_REPO'),
  RATE_LIMITER: Symbol('RATE_LIMITER'),
} as const;
