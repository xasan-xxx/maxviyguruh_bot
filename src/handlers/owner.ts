import { Composer, InlineKeyboard } from "grammy";
import { Account } from "@prisma/client";
import { MyContext } from "../types";
import { prisma } from "../lib/prisma";
import { hashPassword, isLoginTaken, findAccountByOwner, findAccountByLogin } from "../lib/auth";
import { setState, setAccount, clearState, logout, getSession, States } from "../lib/session";
import { ownerMainPanel, backToPanel } from "../lib/keyboards";
import { ADMIN_USERNAME } from "../lib/config";

export const ownerComposer = new Composer<MyContext>();

function formatSom(n: number | null): string {
  return n === null || n === undefined ? "belgilanmagan" : `${n.toLocaleString("uz-UZ")} so'm`;
}

export async function showOwnerPanel(ctx: MyContext, account: Account) {
  await ctx.reply(`👤 Asosiy panel — <b>${account.login}</b>`, {
    parse_mode: "HTML",
    reply_markup: ownerMainPanel(),
  });
}

export async function handlePlainStart(ctx: MyContext) {
  const tgId = BigInt(ctx.from!.id);
  const account = await findAccountByOwner(tgId);

  if (account) {
    if (!account.isActive) {
      await ctx.reply(`🚫 Sizning accountingiz vaqtincha to'xtatilgan. Savollar uchun: @${ADMIN_USERNAME}`);
      return;
    }
    if (account.platformExpiry && account.platformExpiry < new Date()) {
      await ctx.reply(`⏳ Sizning platformadagi obunangiz muddati tugagan. Davom etish uchun @${ADMIN_USERNAME} ga yozing.`);
      return;
    }
    await setAccount(tgId, account.id);
    await showOwnerPanel(ctx, account);
    return;
  }

  await clearState(tgId);
  await ctx.reply(
    "👋 Xush kelibsiz! Bu — repetitor/kurs marketplace platformasi.\n\nO'z shaxsiy accountingizni yaratib, guruhingizga pullik a'zolik sotishni boshlashingiz mumkin.",
    { reply_markup: new InlineKeyboard().text("🆕 Account yaratish", "owner:create_account") }
  );
}

ownerComposer.callbackQuery("owner:create_account", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  const existing = await findAccountByOwner(tgId);
  await ctx.answerCallbackQuery();
  if (existing) {
    await showOwnerPanel(ctx, existing);
    return;
  }
  await setState(tgId, States.AWAITING_LOGIN);
  await ctx.reply("📝 Login kiriting (kamida 3 belgi, probelsiz, unique bo'lishi kerak):");
});

ownerComposer.callbackQuery("owner:panel", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  const account = await findAccountByOwner(tgId);
  await ctx.answerCallbackQuery();
  if (!account) {
    await ctx.reply("❌ Account topilmadi. /start bosing.");
    return;
  }
  await clearState(tgId);
  await showOwnerPanel(ctx, account);
});

ownerComposer.callbackQuery("owner:logout", async (ctx) => {
  await logout(BigInt(ctx.from.id));
  await ctx.answerCallbackQuery({ text: "Chiqdingiz" });
  await ctx.reply("🚪 Tizimdan chiqdingiz. Qayta kirish uchun /start bosing.");
});

ownerComposer.callbackQuery("owner:get_link", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  const account = await findAccountByOwner(tgId);
  await ctx.answerCallbackQuery();
  if (!account) return;
  const username = ctx.me.username;
  const link = `https://t.me/${username}?start=ref_${account.id}`;
  await ctx.reply(`🔗 Sizning referal silkangiz:\n\n<code>${link}</code>\n\nUshbu silkani mijozlaringizga ulashing.`, {
    parse_mode: "HTML",
    reply_markup: backToPanel(),
  });
});

ownerComposer.callbackQuery("owner:info", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  const account = await findAccountByOwner(tgId);
  await ctx.answerCallbackQuery();
  if (!account) return;
  const text = [
    "ℹ️ <b>Ma'lumotlaringiz</b>",
    "",
    `💳 Karta raqami: ${account.cardNumber ?? "belgilanmagan"}`,
    `📅 Kunlik narx: ${formatSom(account.priceDaily)}`,
    `📆 Haftalik narx: ${formatSom(account.priceWeekly)}`,
    `🗓 Oylik narx: ${formatSom(account.priceMonthly)}`,
    `📅 Yillik narx: ${formatSom(account.priceYearly)}`,
  ].join("\n");
  await ctx.reply(text, {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard().text("✏️ Tahrirlash", "owner:edit_info").row().text("⬅️ Orqaga", "owner:panel"),
  });
});

ownerComposer.callbackQuery("owner:edit_info", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  const account = await findAccountByOwner(tgId);
  await ctx.answerCallbackQuery();
  if (!account) return;
  await setState(tgId, States.AWAITING_CARD);
  await ctx.reply("💳 Karta raqamingizni kiriting (masalan: 8600 1234 5678 9012):");
});

ownerComposer.callbackQuery("owner:add_group", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  const account = await findAccountByOwner(tgId);
  await ctx.answerCallbackQuery();
  if (!account) return;
  await setState(tgId, States.AWAITING_GROUP_BIND, { expiresAt: Date.now() + 5 * 60 * 1000 });
  const username = ctx.me.username;
  await ctx.reply(
    [
      "📌 <b>Guruh qo'shish</b>",
      "",
      `1. @${username} botni guruhingizga qo'shing`,
      "2. Botga <b>administrator</b> huquqini bering (a'zolarni chiqarish va taklif havolasi yaratish huquqlari bilan)",
      "3. Botni qo'shishingiz bilan guruh avtomatik ushbu accountga bog'lanadi (keyingi 5 daqiqa ichida)",
      "",
      `Agar avtomatik bog'lanmasa, guruhda quyidagi buyruqni yozing:\n<code>/bind_${account.login}</code>`,
    ].join("\n"),
    { parse_mode: "HTML", reply_markup: backToPanel() }
  );
});

ownerComposer.callbackQuery("owner:members", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  const account = await findAccountByOwner(tgId);
  await ctx.answerCallbackQuery();
  if (!account) return;
  const members = await prisma.member.findMany({
    where: { accountId: account.id, status: { in: ["active", "pending"] } },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  if (members.length === 0) {
    await ctx.reply("📋 Hozircha a'zolar yo'q.", { reply_markup: backToPanel() });
    return;
  }
  const statusEmoji: Record<string, string> = { active: "✅", pending: "⏳" };
  const lines = members.map((m) => {
    const name = m.memberUsername ? `@${m.memberUsername}` : `ID:${m.memberTgId}`;
    const expiry = m.expiresAt ? m.expiresAt.toLocaleDateString("uz-UZ") : "-";
    return `${statusEmoji[m.status] ?? "•"} ${name} — ${m.tariff} — ${m.price.toLocaleString("uz-UZ")} so'm — ${expiry}`;
  });
  await ctx.reply(`📋 <b>A'zolar (${members.length})</b>\n\n${lines.join("\n")}`, {
    parse_mode: "HTML",
    reply_markup: backToPanel(),
  });
});

// /bind_<login> fallback typed inside the group by the account owner
ownerComposer.hears(/^\/bind_(.+)$/, async (ctx) => {
  const chat = ctx.chat;
  if (chat.type !== "group" && chat.type !== "supergroup") return;
  const login = ctx.match[1];
  const account = await findAccountByLogin(login);
  if (!account) {
    await ctx.reply("❌ Bunday login topilmadi.");
    return;
  }
  if (BigInt(ctx.from!.id) !== account.ownerTgId) {
    await ctx.reply("❌ Faqat shu accountning egasi guruhni bog'lashi mumkin.");
    return;
  }
  await prisma.account.update({
    where: { id: account.id },
    data: { groupId: BigInt(chat.id), groupTitle: chat.title ?? null },
  });
  await clearState(account.ownerTgId);
  await ctx.reply(`✅ Ushbu guruh "${account.login}" accountiga bog'landi.`);
});

// Bot added to / promoted in a group -> auto-bind if the owner recently clicked "Guruh qo'shish"
ownerComposer.on("my_chat_member", async (ctx) => {
  const update = ctx.myChatMember;
  const chat = update.chat;
  if (chat.type !== "group" && chat.type !== "supergroup") return;
  const newStatus = update.new_chat_member.status;
  if (newStatus !== "administrator" && newStatus !== "member") return;

  const inviterId = BigInt(update.from.id);
  const account = await findAccountByOwner(inviterId);
  if (!account) return;

  const session = await getSession(inviterId);
  if (session.state !== States.AWAITING_GROUP_BIND) return;
  const tempData = (session.tempData as { expiresAt?: number } | null) || {};
  if (!tempData.expiresAt || Date.now() > tempData.expiresAt) return;

  await prisma.account.update({
    where: { id: account.id },
    data: { groupId: BigInt(chat.id), groupTitle: chat.title ?? null },
  });
  await setState(inviterId, null);

  if (newStatus === "administrator") {
    await ctx.api.sendMessage(Number(inviterId), `✅ Guruh muvaffaqiyatli bog'landi: <b>${chat.title}</b>`, {
      parse_mode: "HTML",
    });
  } else {
    await ctx.api.sendMessage(
      Number(inviterId),
      `⚠️ Guruh bog'landi: <b>${chat.title}</b>, lekin botga hali administrator huquqi berilmagan. A'zolarni tasdiqlash va chiqarish to'g'ri ishlashi uchun botga administrator huquqini bering.`,
      { parse_mode: "HTML" }
    );
  }
});

export async function handleAccountCreationText(ctx: MyContext) {
  const tgId = BigInt(ctx.from!.id);
  const text = ctx.message?.text?.trim();
  const state = ctx.dbSession.state;
  if (!text) return;

  if (state === States.AWAITING_LOGIN) {
    if (text.length < 3 || /\s/.test(text)) {
      await ctx.reply("❌ Login kamida 3 belgidan iborat bo'lishi va probel bo'lmasligi kerak. Qayta kiriting:");
      return;
    }
    if (await isLoginTaken(text)) {
      await ctx.reply("❌ Bu login band. Boshqa login kiriting:");
      return;
    }
    await setState(tgId, States.AWAITING_PASSWORD, { login: text });
    await ctx.reply("🔒 Endi parol o'ylab kiriting (kamida 4 belgi):");
    return;
  }

  if (state === States.AWAITING_PASSWORD) {
    if (text.length < 4) {
      await ctx.reply("❌ Parol kamida 4 belgidan iborat bo'lishi kerak. Qayta kiriting:");
      return;
    }
    const tempData = (ctx.dbSession.tempData as { login?: string } | null) || {};
    const login = tempData.login;
    if (!login) {
      await setState(tgId, null);
      await ctx.reply("❌ Xatolik yuz berdi, qaytadan boshlang: /start");
      return;
    }
    if (await isLoginTaken(login)) {
      await setState(tgId, States.AWAITING_LOGIN);
      await ctx.reply("❌ Kechirasiz, bu login orada band bo'lib qoldi. Boshqa login kiriting:");
      return;
    }
    const passwordHash = await hashPassword(text);
    let account: Account;
    try {
      account = await prisma.account.create({ data: { ownerTgId: tgId, login, passwordHash } });
    } catch {
      await setState(tgId, States.AWAITING_LOGIN);
      await ctx.reply("❌ Bu login endi band. Boshqa login kiriting:");
      return;
    }
    await setState(tgId, null);
    await setAccount(tgId, account.id);
    await ctx.reply("✅ Account muvaffaqiyatli yaratildi!");
    await showOwnerPanel(ctx, account);
    return;
  }
}

const PRICE_STEPS: Record<string, { field: "priceDaily" | "priceWeekly" | "priceMonthly" | "priceYearly"; next: string | null; prompt: string }> = {
  [States.AWAITING_PRICE_DAILY]: {
    field: "priceDaily",
    next: States.AWAITING_PRICE_WEEKLY,
    prompt: "📆 Haftalik tarif narxini so'mda kiriting (agar taklif qilmasangiz 0 yozing):",
  },
  [States.AWAITING_PRICE_WEEKLY]: {
    field: "priceWeekly",
    next: States.AWAITING_PRICE_MONTHLY,
    prompt: "🗓 Oylik tarif narxini so'mda kiriting (agar taklif qilmasangiz 0 yozing):",
  },
  [States.AWAITING_PRICE_MONTHLY]: {
    field: "priceMonthly",
    next: States.AWAITING_PRICE_YEARLY,
    prompt: "📅 Yillik tarif narxini so'mda kiriting (agar taklif qilmasangiz 0 yozing):",
  },
  [States.AWAITING_PRICE_YEARLY]: { field: "priceYearly", next: null, prompt: "" },
};

export async function handleInfoEditText(ctx: MyContext) {
  const tgId = BigInt(ctx.from!.id);
  const text = ctx.message?.text?.trim();
  const state = ctx.dbSession.state;
  if (!text) return;

  const account = await findAccountByOwner(tgId);
  if (!account) {
    await setState(tgId, null);
    await ctx.reply("❌ Account topilmadi. /start bosing.");
    return;
  }

  if (state === States.AWAITING_CARD) {
    const digits = text.replace(/\D/g, "");
    if (digits.length < 12) {
      await ctx.reply("❌ Karta raqami noto'g'ri. Qaytadan kiriting:");
      return;
    }
    await prisma.account.update({ where: { id: account.id }, data: { cardNumber: text } });
    await setState(tgId, States.AWAITING_PRICE_DAILY);
    await ctx.reply("📅 Kunlik tarif narxini so'mda kiriting (agar taklif qilmasangiz 0 yozing):");
    return;
  }

  const step = state ? PRICE_STEPS[state] : undefined;
  if (step) {
    const cleaned = text.replace(/\s/g, "");
    if (!/^\d+$/.test(cleaned)) {
      await ctx.reply("❌ Faqat son kiriting (masalan: 50000). Qaytadan kiriting:");
      return;
    }
    const value = parseInt(cleaned, 10);
    await prisma.account.update({ where: { id: account.id }, data: { [step.field]: value === 0 ? null : value } });
    if (step.next) {
      await setState(tgId, step.next);
      await ctx.reply(step.prompt);
    } else {
      await setState(tgId, null);
      const updated = await findAccountByOwner(tgId);
      await ctx.reply("✅ Ma'lumotlar saqlandi!");
      await showOwnerPanel(ctx, updated!);
    }
  }
}
