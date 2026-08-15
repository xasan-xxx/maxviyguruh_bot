import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Environment variable ${name} is required but not set`);
  }
  return value;
}

export const BOT_TOKEN = required("BOT_TOKEN");
export const DATABASE_URL = required("DATABASE_URL");
export const ADMIN_TELEGRAM_ID = BigInt(required("ADMIN_TELEGRAM_ID"));
export const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "XasanUsername";
