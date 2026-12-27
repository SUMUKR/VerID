import dotenv from "dotenv";

dotenv.config();

function requiredEnv(name: string): string {
  const val = process.env[name];
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: requiredEnv("DATABASE_URL"),
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  jwtSecret: requiredEnv("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "1d",
  encryptionKeyHex: requiredEnv("ENCRYPTION_KEY_HEX"),
  idHmacSecret: requiredEnv("ID_HMAC_SECRET"),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  aiServiceUrl: process.env.AI_SERVICE_URL ?? "http://ai-service:8000",
  uploadDir: process.env.UPLOAD_DIR ?? "./storage/encrypted",
  lockerApiKey: requiredEnv("LOCKER_API_KEY"),
};
