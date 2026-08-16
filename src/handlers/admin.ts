import { Composer } from "grammy";
import { MyContext } from "../types";
import { prisma } from "../lib/prisma";
import { addDays } from "../lib/tariff";
import { isOwner } from "../lib/auth";
import { ADMIN_TELEGRAM_ID } from "../lib/config";
import { setState, clearState, States } from "../lib/session";
import { getAdminUsername, setAdminUsername } from "../lib/settings";

// Mounted in bot.ts via bot.filter(isAdmin, adminComposer) — every handler here runs
// for anyone who passes the DB-aware isAdmin() check (the bot owner, plus anyone added
// via /add_admin_<id>). Handlers reserved for the bot owner alone additionally check
// isOwner() themselves — see /add_admin_ and /remove_admin_ below.
export const adminComposer = new Composer<MyContext>();

adminComposer.hears(/^\/user_(.+)_(\d+)kun$/, async (ctx) => {
  const [, login, daysRaw] = ctx.match;
  const days = parseInt(daysRaw, 10);
  const account = await prisma.account.findUnique({ where: { login } });
  if (!account) {
    await ctx.reply(`❌ "${login}" login topilmadi.`);
    return;
  }
  const base = account.platformExpiry && account.platformExpiry > new Date() ? account.platformExpiry : new Date();
  const newExpiry = addDays(base, days);
  await prisma.account.update({ where: { id: account.id }, data: { platformExpiry: newExpiry } });
  await ctx.reply(`✅ "${login}" accountiga ${days} kun qo'shildi. Yangi muddat: ${newExpiry.toLocaleDateString("uz-UZ")}`);
});

adminComposer.hears(/^\/user_(.+)_stop$/, async (ctx) => {
  const login = ctx.match[1];
  const account = await prisma.account.findUnique({ where: { login } });
  if (!account) {
    await ctx.reply(`❌ "${login}" login topilmadi.`);
    return;
  }
  await prisma.account.update({ where: { id: account.id }, data: { isActive: false } });
  await ctx.reply(`⛔ "${login}" account to'xtatildi.`);
});

adminComposer.hears(/^\/user_(.+)_start$/, async (ctx) => {
  const login = ctx.match[1];
  const account = await prisma.account.findUnique({ where: { login } });
  if (!account) {
    await ctx.reply(`❌ "${login}" login topilmadi.`);
    return;
  }
  await prisma.account.update({ where: { id: account.id }, data: { isActive: true } });
  await ctx.reply(`✅ "${login}" account faollashtirildi.`);
});

// Raises how many accounts a Telegram user is allowed to open (default is 1, see
// OwnerPermission.maxAccounts). Each call adds one more slot.
adminComposer.hears(/^\/addac_(\d+)$/, async (ctx) => {
  const targetTgId = BigInt(ctx.match[1]);
  const permission = await prisma.ownerPermission.upsert({
    where: { telegramId: targetTgId },
    update: { maxAccounts: { increment: 1 } },
    create: { telegramId: targetTgId, maxAccounts: 2 }, // default 1 + 1 = 2
  });
  await ctx.reply(`✅ Foydalanuvchi ${targetTgId} uchun endi ${permission.maxAccounts} ta account ochish ruxsati bor.`);
});

adminComposer.command("accounts", async (ctx) => {
  const accounts = await prisma.account.findMany({ orderBy: { createdAt: "desc" } });
  if (accounts.length === 0) {
    await ctx.reply("Hozircha accountlar yo'q.");
    return;
  }
  const lines = accounts.map((a) => {
    const expiry = a.platformExpiry ? a.platformExpiry.toLocaleDateString("uz-UZ") : "belgilanmagan";
    const status = a.isActive ? "✅ faol" : "⛔ to'xtatilgan";
    return `• <b>${a.login}</b> — ${a.groupTitle ?? "guruh ulanmagan"} — muddat: ${expiry} — ${status}`;
  });
  await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
});

adminComposer.command("stats", async (ctx) => {
  const [totalAccounts, activeAccounts, totalMembers, pendingPayments] = await Promise.all([
    prisma.account.count(),
    prisma.account.count({ where: { isActive: true } }),
    prisma.member.count({ where: { status: "active" } }),
    prisma.member.count({ where: { status: "pending" } }),
  ]);

  await ctx.reply(
    [
      "📊 <b>Statistika</b>",
      "",
      `👥 Jami accountlar: ${totalAccounts}`,
      `✅ Faol accountlar: ${activeAccounts}`,
      `🎟 Faol a'zoliklar: ${totalMembers}`,
      `⏳ Tasdiqlanmagan to'lovlar: ${pendingPayments}`,
    ].join("\n"),
    { parse_mode: "HTML" }
  );
});

adminComposer.hears(/^\/accinfo_(.+)$/, async (ctx) => {
  const login = ctx.match[1];
  const account = await prisma.account.findUnique({
    where: { login },
    include: { members: { where: { status: "active" } } },
  });

  if (!account) {
    await ctx.reply(`❌ "${login}" login topilmadi.`);
    return;
  }

  await ctx.reply(
    [
      `📄 <b>Account: ${account.login}</b>`,
      `🆔 Owner Telegram ID: <code>${account.ownerTgId}</code>`,
      `🏷 Guruh: ${account.groupTitle ?? "ulanmagan"}`,
      `📅 Platforma muddati: ${account.platformExpiry?.toLocaleDateString("uz-UZ") ?? "yo'q"}`,
      `✅ Holati: ${account.isActive ? "faol" : "o'chirilgan"}`,
      `👥 Faol a'zolar soni: ${account.members.length}`,
    ].join("\n"),
    { parse_mode: "HTML" }
  );
});

// Sends a message to every distinct account-owner Telegram ID (an owner with several
// accounts still only receives it once).
adminComposer.hears(/^\/broadcast (.+)$/s, async (ctx) => {
  const message = ctx.match[1];
  const accounts = await prisma.account.findMany({ distinct: ["ownerTgId"] });

  let sent = 0;
  for (const acc of accounts) {
    try {
      await ctx.api.sendMessage(Number(acc.ownerTgId), `📢 Admin xabari:\n\n${message}`);
      sent++;
    } catch {
      // foydalanuvchi botni bloklagan yoki hali botga murojaat qilmagan bo'lishi mumkin — o'tkazib yuboramiz
    }
  }

  await ctx.reply(`✅ Xabar ${sent} ta foydalanuvchiga yuborildi (jami ${accounts.length} ta account egasi).`);
});

// Grants admin rights. Restricted to the bot owner: an added admin must not be able to
// add further admins.
adminComposer.hears(/^\/add_admin_(\d+)$/, async (ctx) => {
  if (!isOwner(ctx.from!.id)) {
    await ctx.reply("❌ Bu buyruq faqat bot egasi uchun.");
    return;
  }

  const targetId = BigInt(ctx.match[1]);
  await prisma.admin.upsert({
    where: { telegramId: targetId },
    update: {},
    create: { telegramId: targetId },
  });

  await ctx.reply(`✅ ${targetId} endi admin. U barcha admin buyruqlaridan foydalana oladi.`);
});

adminComposer.hears(/^\/remove_admin_(\d+)$/, async (ctx) => {
  if (!isOwner(ctx.from!.id)) {
    await ctx.reply("❌ Bu buyruq faqat bot egasi uchun.");
    return;
  }

  const targetId = BigInt(ctx.match[1]);
  await prisma.admin.deleteMany({ where: { telegramId: targetId } });
  await ctx.reply(`❌ ${targetId} adminlikdan olib tashlandi.`);
});

adminComposer.command("admins", async (ctx) => {
  const admins = await prisma.admin.findMany({ orderBy: { addedAt: "asc" } });
  const list = admins.map((a) => `- <code>${a.telegramId}</code>`).join("\n") || "Qo'shimcha admin yo'q.";

  await ctx.reply(`👑 Bot egasi: <code>${ADMIN_TELEGRAM_ID}</code>\n\n📋 Qo'shimcha adminlar:\n${list}`, {
    parse_mode: "HTML",
  });
});

// Lets the bot owner change which @username the "Admin bilan bog'lanish" buttons point
// to, without touching code. ADMIN_TELEGRAM_ID (who may run this) never changes; only the
// displayed contact username does — see lib/settings.ts.
adminComposer.command("admin_username", async (ctx) => {
  if (!isOwner(ctx.from!.id)) {
    await ctx.reply("❌ Bu buyruq faqat bot egasi uchun.");
    return;
  }

  const current = await getAdminUsername();
  await setState(BigInt(ctx.from!.id), States.AWAITING_NEW_ADMIN_USERNAME);
  await ctx.reply(
    `⚙️ Joriy admin username: @${current}\n\nYangi username kiriting (@ belgisi bilan yoki bilansiz, masalan: xasan_1):`
  );
});

adminComposer.on("message:text", async (ctx, next) => {
  if (ctx.dbSession.state !== States.AWAITING_NEW_ADMIN_USERNAME) {
    await next();
    return;
  }
  if (!isOwner(ctx.from!.id)) {
    await clearState(BigInt(ctx.from!.id));
    await next();
    return;
  }

  let newUsername = ctx.message.text.trim();
  if (newUsername.startsWith("@")) newUsername = newUsername.slice(1);

  if (!/^[a-zA-Z0-9_]{5,32}$/.test(newUsername)) {
    await ctx.reply(
      "❌ Noto'g'ri username formati. Username 5-32 belgidan iborat bo'lishi va faqat harflar, raqamlar, pastki chiziqdan tashkil topishi kerak. Qaytadan urinib ko'ring:"
    );
    return;
  }

  await setAdminUsername(newUsername);
  await clearState(BigInt(ctx.from!.id));
  await ctx.reply(
    `✅ Admin username muvaffaqiyatli o'zgartirildi: @${newUsername}\n\nEndi barcha "Admin bilan bog'lanish" tugmalari shu username'ga yo'naltiriladi.`
  );
});
