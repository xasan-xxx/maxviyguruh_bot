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

export async function findAccountByOwner(ownerTgId: bigint) {
  return prisma.account.findUnique({ where: { ownerTgId } });
}

export async function findAccountByLogin(login: string) {
  return prisma.account.findUnique({ where: { login } });
}
