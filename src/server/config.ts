export interface ServerConfig {
  nodeEnv: string;
  isTest: boolean;
  isProduction: boolean;
  port: number;
  databaseUrl?: string;
  redisUrl?: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  adminToken: string;
  geminiApiKey?: string;
  secondaryAiEndpoint?: string;
  secondaryAiApiKey?: string;
  secondaryAiModel?: string;
}

const requireEnv = (name: string, fallbackForTest: string, isTest: boolean) => {
  const value = process.env[name];
  if (value) return value;
  if (isTest) return fallbackForTest;
  throw new Error(`${name} is required outside NODE_ENV=test.`);
};

export const loadConfig = (): ServerConfig => {
  const nodeEnv = process.env.NODE_ENV || "development";
  const isTest = nodeEnv === "test";

  return {
    nodeEnv,
    isTest,
    isProduction: nodeEnv === "production",
    port: Number(process.env.PORT ?? 3000),
    databaseUrl: isTest ? process.env.DATABASE_URL : requireEnv("DATABASE_URL", "", isTest),
    redisUrl: isTest ? process.env.REDIS_URL : requireEnv("REDIS_URL", "", isTest),
    jwtSecret: requireEnv("JWT_SECRET", "test-jwt-secret", isTest),
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || "8h",
    adminToken: requireEnv("ADMIN_TOKEN", "test-admin-token", isTest),
    geminiApiKey: process.env.GEMINI_API_KEY,
    secondaryAiEndpoint: process.env.SECONDARY_AI_ENDPOINT,
    secondaryAiApiKey: process.env.SECONDARY_AI_API_KEY,
    secondaryAiModel: process.env.SECONDARY_AI_MODEL,
  };
};
