import { Prisma, Session } from "@prisma/client";
import { prisma } from "./prisma";

/**
 * FSM state names used across the bot. Kept as string literals in the DB
 * (Session.state) but centralized here so handlers stay in sync.
 */
export const States = {
  AWAITING_LOGIN: "awaiting_login",
  AWAITING_PASSWORD: "awaiting_password",
  AWAITING_LOGIN_EXISTING: "awaiting_login_existing",
  AWAITING_PASSWORD_EXISTING: "awaiting_password_existing",
  AWAITING_CARD: "awaiting_card",
  AWAITING_PRICE_DAILY: "awaiting_price_daily",
  AWAITING_PRICE_WEEKLY: "awaiting_price_weekly",
  AWAITING_PRICE_MONTHLY: "awaiting_price_monthly",
  AWAITING_PRICE_YEARLY: "awaiting_price_yearly",
  AWAITING_GROUP_BIND: "awaiting_group_bind",
  AWAITING_RECEIPT: "awaiting_receipt",
  AWAITING_NEW_ADMIN_USERNAME: "awaiting_new_admin_username",
} as const;

export async function getSession(telegramId: bigint): Promise<Session> {
  const existing = await prisma.session.findUnique({ where: { telegramId } });
  if (existing) return existing;
  return prisma.session.create({ data: { telegramId } });
}

export async function setState(
  telegramId: bigint,
  state: string | null,
  tempData?: Prisma.InputJsonValue | typeof Prisma.JsonNull
): Promise<Session> {
  return prisma.session.upsert({
    where: { telegramId },
    create: { telegramId, state, tempData: tempData ?? Prisma.JsonNull },
    update: { state, tempData: tempData ?? Prisma.JsonNull },
  });
}

export async function mergeTempData(
  telegramId: bigint,
  patch: Record<string, unknown>
): Promise<Session> {
  const session = await getSession(telegramId);
  const current = (session.tempData as Record<string, unknown>) || {};
  const merged = { ...current, ...patch };
  return prisma.session.update({
    where: { telegramId },
    data: { tempData: merged as Prisma.InputJsonValue },
  });
}

export async function setAccount(telegramId: bigint, accountId: string | null): Promise<Session> {
  return prisma.session.upsert({
    where: { telegramId },
    create: { telegramId, accountId },
    update: { accountId },
  });
}

export async function clearState(telegramId: bigint): Promise<Session> {
  return prisma.session.upsert({
    where: { telegramId },
    create: { telegramId, state: null, tempData: Prisma.JsonNull },
    update: { state: null, tempData: Prisma.JsonNull },
  });
}

export async function logout(telegramId: bigint): Promise<Session> {
  return prisma.session.upsert({
    where: { telegramId },
    create: { telegramId, accountId: null, state: null, tempData: Prisma.JsonNull },
    update: { accountId: null, state: null, tempData: Prisma.JsonNull },
  });
}
