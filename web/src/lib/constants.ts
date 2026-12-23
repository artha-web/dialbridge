/** Compliance and security limits. Hardcoded on purpose; the UI cannot raise them. */
export const LIMITS = {
  DAILY_CALL_LIMIT: 200,
  MAX_QUEUE_ITEMS: 100,
  MIN_GAP_SEC: 30,
  MAX_CONSECUTIVE_FAILURES: 5,
  API_RATE_LIMIT_PER_MIN: 60,
  API_MAX_NUMBERS_PER_REQUEST: 100,
  AUDIO_MAX_BYTES: 10 * 1024 * 1024,
  AUDIO_URL_TTL_SEC: 60 * 60,
  PAIRING_TTL_MS: 5 * 60 * 1000,
  MASK_AFTER_MS: 24 * 60 * 60 * 1000,
  AGENT_HEARTBEAT_TIMEOUT_MS: 45 * 1000,
  SESSION_TTL_DAYS: 7,
  AGENT_TOKEN_TTL_DAYS: 180,
} as const;

export const SESSION_COOKIE = "dialbridge_session";
