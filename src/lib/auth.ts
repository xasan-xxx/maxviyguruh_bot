import bcrypt from "bcrypt";
import { prisma } from "./prisma";
import { ADMIN_TELEGRAM_ID } from "./config";

const SALT_ROUNDS = 10;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function isLoginTaken(login: string): Promise<boolean> {
  const existing = await prisma.account.findUnique({ where: { login } });
  return existing !== null;
}

// ownerTgId is no longer unique — one Telegram user may own several accounts
// once OwnerPermission.maxAccounts allows it.
export async function findAccountsByOwner(ownerTgId: bigint) {
  return prisma.account.findMany({ where: { ownerTgId }, orderBy: { createdAt: "asc" } });
}

export async function countAccountsByOwner(ownerTgId: bigint): Promise<number> {
  return prisma.account.count({ where: { ownerTgId } });
}

export async function getMaxAccountsAllowed(ownerTgId: bigint): Promise<number> {
  const permission = await prisma.ownerPermission.findUnique({ where: { telegramId: ownerTgId } });
  return permission?.maxAccounts ?? 1;
}

export async function findAccountByLogin(login: string) {
  return prisma.account.findUnique({ where: { login } });
}

// The bot owner (ADMIN_TELEGRAM_ID) is always an admin and is never stored in the
// Admin table — everyone else must be added via /add_admin_<id>.
export function isOwner(telegramId: number | bigint | string): boolean {
  return BigInt(telegramId) === ADMIN_TELEGRAM_ID;
}

export async function isAdmin(telegramId: number | bigint | string): Promise<boolean> {
  const id = BigInt(telegramId);
  if (id === ADMIN_TELEGRAM_ID) return true;
  const admin = await prisma.admin.findUnique({ where: { telegramId: id } });
  return admin !== null;
}
