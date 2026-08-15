import bcrypt from "bcrypt";
import { prisma } from "./prisma";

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
