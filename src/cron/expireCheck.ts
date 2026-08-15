import cron from "node-cron";
import { Bot } from "grammy";
import { MyContext } from "../types";
import { prisma } from "../lib/prisma";
import { addDays } from "../lib/tariff";

export function startExpireCron(bot: Bot<MyContext>) {
  cron.schedule("0 * * * *", () => {
    runExpireCheck(bot).catch((err) => console.error("expireCheck failed:", err));
  });
  console.log("⏰ Expire-check cron scheduled (hourly)");
}

export async function runExpireCheck(bot: Bot<MyContext>) {
  const now = new Date();

  const expired = await prisma.member.findMany({
    where: { status: "active", expiresAt: { lt: now } },
    include: { account: true },
  });

  for (const member of expired) {
    // Atomic guard: skip if another cron run already claimed this member.
    const claimed = await prisma.member.updateMany({
      where: { id: member.id, status: "active" },
      data: { status: "expired" },
    });
    if (claimed.count === 0) continue;

    if (member.account.groupId) {
      try {
        await bot.api.banChatMember(Number(member.account.groupId), Number(member.memberTgId));
        await bot.api.unbanChatMember(Number(member.account.groupId), Number(member.memberTgId));
      } catch (err) {
        console.error(`Failed to remove member ${member.memberTgId} from group ${member.account.groupId}:`, err);
      }
    }

    try {
      await bot.api.sendMessage(
        Number(member.memberTgId),
        "⏳ Obunangiz muddati tugadi va guruhdan chiqarildingiz. Qayta a'zo bo'lish uchun account egasining referal silkasidan foydalaning."
      );
    } catch {
      // user may have blocked the bot; safe to ignore
    }
  }

  // Reminder: notify members expiring within the next 24h, once each.
  const in24h = addDays(now, 1);
  const expiringSoon = await prisma.member.findMany({
    where: { status: "active", expiresAt: { gte: now, lte: in24h }, reminderSent: false },
  });

  for (const member of expiringSoon) {
    try {
      await bot.api.sendMessage(
        Number(member.memberTgId),
        "⏰ Obunangiz muddati 24 soat ichida tugaydi. Yangilash uchun account egasi bilan bog'laning."
      );
    } catch {
      // ignore blocked users
    } finally {
      await prisma.member.update({ where: { id: member.id }, data: { reminderSent: true } });
    }
  }
}
