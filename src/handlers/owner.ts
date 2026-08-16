import { Composer, InlineKeyboard, NextFunction } from "grammy";
import { Account } from "@prisma/client";
import { MyContext } from "../types";
import { prisma } from "../lib/prisma";
import {
  hashPassword,
  verifyPassword,
  isLoginTaken,
  countAccountsByOwner,
  getMaxAccountsAllowed,
  findAccountByLogin,
} from "../lib/auth";
import { setState, setAccount, clearState, logout, getSession, States } from "../lib/session";
import { ownerMainPanel, backToPanel } from "../lib/keyboards";
import { getAdminContactUrl, getAdminUsername } from "../lib/settings";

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

// Reports isActive/platformExpiry problems instead of showing the panel, when relevant.
async function tryShowPanelOrExplainStatus(ctx: MyContext, account: Account): Promise<void> {
  if (!account.isActive) {
    const adminUsername = await getAdminUsername();
    await ctx.reply(`🚫 Sizning accountingiz vaqtincha to'xtatilgan. Savollar uchun: @${adminUsername}`);
    return;
  }
  if (account.platformExpiry && account.platformExpiry < new Date()) {
    const adminUsername = await getAdminUsername();
    await ctx.reply(`⏳ Sizning platformadagi obunangiz muddati tugagan. Davom etish uchun @${adminUsername} ga yozing.`);
    return;
  }
  await showOwnerPanel(ctx, account);
}

// Session.accountId is the "currently signed in" flag — separate from Account.ownerTgId,
// which only says this Telegram user owns *an* account somewhere. Panel actions must only
// ever act on the account the session says is signed in, and only after /start's own
// isActive/platformExpiry checks have passed for that sign-in.
async function getLoggedInAccount(ctx: MyContext): Promise<Account | null> {
  const accountId = ctx.dbSession.accountId;
  if (!accountId) return null;
  return prisma.account.findUnique({ where: { id: accountId } });
}

// Gate for every owner-panel callback: refuses stale buttons left over from a message
// sent before the user logged out (Telegram can't retract old inline keyboards for us).
async function requireLogin(ctx: MyContext, next: NextFunction) {
  if (!ctx.dbSession.accountId) {
    await ctx.answerCallbackQuery({
      text: "⛔ Sessiyangiz tugagan. Iltimos /start bosing va qayta kiring.",
      show_alert: true,
    });
    return;
  }
  await next();
}

export async function handlePlainStart(ctx: MyContext) {
  const tgId = BigInt(ctx.from!.id);

  if (ctx.dbSession.accountId) {
    const account = await prisma.account.findUnique({ where: { id: ctx.dbSession.accountId } });
    if (account) {
      await clearState(tgId);
      await tryShowPanelOrExplainStatus(ctx, account);
      return;
    }
    // Session pointed at an account that no longer exists — drop the stale login.
    await logout(tgId);
  } else {
    await clearState(tgId);
  }

  const existingCount = await countAccountsByOwner(tgId);

  // Show the "what is this bot" explainer exactly once, before the very first login/register
  // buttons a genuinely new user sees — never again once introShown is set. Anyone who
  // already owns an account or has ever been a paying member is never "new" here, even if
  // introShown happens to still be false for them (e.g. rows from before this flag existed).
  if (!ctx.dbSession.introShown) {
    const hasBeenMember = await prisma.member.findFirst({ where: { memberTgId: tgId } });
    if (existingCount === 0 && !hasBeenMember) {
      await ctx.reply(
        [
          "👋 Assalomu alaykum! *Maxfiy Guruh* botiga xush kelibsiz.",
          "",
          "Bu bot orqali siz:",
          "",
          "🔐 O'z pullik Telegram guruhingizni ochib, unga a'zolikni avtomatik boshqarishingiz mumkin (repetitorlar, kurs egalari, klub adminlari uchun)",
          "",
          "💳 Mijozlaringiz sizning shaxsiy silkangiz orqali kirib, kunlik/haftalik/oylik/yillik tarif tanlab, to'lov qiladi",
          "",
          "✅ Siz to'lovni tasdiqlaysiz — mijoz avtomatik guruhga qo'shiladi, muddat tugaganda esa avtomatik chiqariladi",
          "",
          "Boshlash uchun pastdagi tugmalardan birini tanlang 👇",
        ].join("\n"),
        { parse_mode: "Markdown" }
      );
    }
    await prisma.session.update({ where: { telegramId: tgId }, data: { introShown: true } });
  }

  const keyboard = new InlineKeyboard();
  if (existingCount > 0) {
    keyboard.text("🔑 Kirish", "owner:login_start").row();
  }
  keyboard.text(existingCount > 0 ? "🆕 Yangi account ochish" : "🆕 Account yaratish", "owner:create_account");

  const introText =
    existingCount > 0
      ? "👋 Xush kelibsiz! Mavjud accountingizga kirish uchun login/parolni kiriting, yoki (ruxsat bo'lsa) yangi account oching."
      : "👋 Xush kelibsiz! Bu — repetitor/kurs marketplace platformasi.\n\nO'z shaxsiy accountingizni yaratib, guruhingizga pullik a'zolik sotishni boshlashingiz mumkin.";

  await ctx.reply(introText, { reply_markup: keyboard });
}

ownerComposer.callbackQuery("owner:create_account", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  await ctx.answerCallbackQuery();

  const maxAllowed = await getMaxAccountsAllowed(tgId);
  const existingCount = await countAccountsByOwner(tgId);

  if (existingCount >= maxAllowed) {
    const adminUrl = await getAdminContactUrl();
    await ctx.reply(
      `❌ Siz allaqachon ${existingCount} ta account ochgansiz. Yana account ochish uchun admin bilan bog'laning.`,
      { reply_markup: new InlineKeyboard().url("💬 Admin bilan bog'lanish", adminUrl) }
    );
    return;
  }

  await setState(tgId, States.AWAITING_LOGIN);
  await ctx.reply("📝 Login kiriting (kamida 3 belgi, probelsiz, unique bo'lishi kerak):");
});

ownerComposer.callbackQuery("owner:login_start", async (ctx) => {
  const tgId = BigInt(ctx.from.id);
  const existingCount = await countAccountsByOwner(tgId);
  await ctx.answerCallbackQuery();
  if (existingCount === 0) {
    await ctx.reply("❌ Sizda account topilmadi. /start bosing.");
    return;
  }
  await setState(tgId, States.AWAITING_LOGIN_EXISTING);
  await ctx.reply("📝 Login kiriting:");
});

ownerComposer.callbackQuery("owner:panel", requireLogin, async (ctx) => {
  const account = await getLoggedInAccount(ctx);
  await ctx.answerCallbackQuery();
  if (!account) {
    await ctx.reply("❌ Account topilmadi. /start bosing.");
    return;
  }
  await clearState(BigInt(ctx.from.id));
  await showOwnerPanel(ctx, account);
});

ownerComposer.callbackQuery("owner:logout", async (ctx) => {
  await logout(BigInt(ctx.from.id));
  await ctx.answerCallbackQuery({ text: "Chiqdingiz" });
  await ctx.reply("🚪 Tizimdan chiqdingiz. Qayta kirish uchun /start bosing.");
});

ownerComposer.callbackQuery("owner:get_link", requireLogin, async (ctx) => {
  const account = await getLoggedInAccount(ctx);
  await ctx.answerCallbackQuery();
  if (!account) return;
  const username = ctx.me.username;
  const link = `https://t.me/${username}?start=ref_${account.id}`;
  await ctx.reply(`🔗 Sizning referal silkangiz:\n\n<code>${link}</code>\n\nUshbu silkani mijozlaringizga ulashing.`, {
    parse_mode: "HTML",
    reply_markup: backToPanel(),
  });
});

ownerComposer.callbackQuery("owner:info", requireLogin, async (ctx) => {
  const account = await getLoggedInAccount(ctx);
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

ownerComposer.callbackQuery("owner:edit_info", requireLogin, async (ctx) => {
  const account = await getLoggedInAccount(ctx);
  await ctx.answerCallbackQuery();
  if (!account) return;
  await setState(BigInt(ctx.from.id), States.AWAITING_CARD);
  await ctx.reply("💳 Karta raqamingizni kiriting (masalan: 8600 1234 5678 9012):");
});

ownerComposer.callbackQuery("owner:add_group", requireLogin, async (ctx) => {
  const account = await getLoggedInAccount(ctx);
  await ctx.answerCallbackQuery();
  if (!account) return;
  const tgId = BigInt(ctx.from.id);
  // accountId is stored explicitly: an owner may now have several accounts, so we can't
  // infer which one a newly-added group belongs to just from ownerTgId anymore.
  await setState(tgId, States.AWAITING_GROUP_BIND, { accountId: account.id, expiresAt: Date.now() + 5 * 60 * 1000 });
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

ownerComposer.callbackQuery("owner:members", requireLogin, async (ctx) => {
  const account = await getLoggedInAccount(ctx);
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

  const session = await getSession(inviterId);
  if (session.state !== States.AWAITING_GROUP_BIND) return;
  const tempData = (session.tempData as { accountId?: string; expiresAt?: number } | null) || {};
  if (!tempData.accountId || !tempData.expiresAt || Date.now() > tempData.expiresAt) return;

  const account = await prisma.account.findUnique({ where: { id: tempData.accountId } });
  if (!account) return;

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
    // Re-check the account limit here too: the first check ran when "Account
    // yaratish" was tapped, and this step can be reached much later.
    const maxAllowed = await getMaxAccountsAllowed(tgId);
    const existingCount = await countAccountsByOwner(tgId);
    if (existingCount >= maxAllowed) {
      await setState(tgId, null);
      const adminUrl = await getAdminContactUrl();
      await ctx.reply(
        `❌ Siz allaqachon ${existingCount} ta account ochgansiz. Yana account ochish uchun admin bilan bog'laning.`,
        { reply_markup: new InlineKeyboard().url("💬 Admin bilan bog'lanish", adminUrl) }
      );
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

export async function handleLoginText(ctx: MyContext) {
  const tgId = BigInt(ctx.from!.id);
  const text = ctx.message?.text?.trim();
  const state = ctx.dbSession.state;
  if (!text) return;

  if (state === States.AWAITING_LOGIN_EXISTING) {
    const account = await findAccountByLogin(text);
    // The login/password pair only lets the Telegram account that created it sign back
    // in — it is not a portable credential for other Telegram accounts.
    if (!account || account.ownerTgId !== tgId) {
      await ctx.reply("❌ Login noto'g'ri yoki bu login sizga tegishli emas. Qaytadan kiriting:");
      return;
    }
    await setState(tgId, States.AWAITING_PASSWORD_EXISTING, { login: text });
    await ctx.reply("🔒 Parolni kiriting:");
    return;
  }

  if (state === States.AWAITING_PASSWORD_EXISTING) {
    const tempData = (ctx.dbSession.tempData as { login?: string } | null) || {};
    const login = tempData.login;
    const account = login ? await findAccountByLogin(login) : null;
    if (!account || account.ownerTgId !== tgId) {
      await setState(tgId, null);
      await ctx.reply("❌ Xatolik yuz berdi, qaytadan boshlang: /start");
      return;
    }
    const ok = await verifyPassword(text, account.passwordHash);
    if (!ok) {
      await ctx.reply("❌ Parol noto'g'ri. Qaytadan kiriting:");
      return;
    }
    await setState(tgId, null);
    await setAccount(tgId, account.id);
    await ctx.reply("✅ Muvaffaqiyatli kirdingiz!");
    await tryShowPanelOrExplainStatus(ctx, account);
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

  const account = await getLoggedInAccount(ctx);
  if (!account) {
    await setState(tgId, null);
    await ctx.reply("❌ Sessiyangiz tugagan. /start bosing va qayta kiring.");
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
      const updated = await prisma.account.findUnique({ where: { id: account.id } });
      await ctx.reply("✅ Ma'lumotlar saqlandi!");
      await showOwnerPanel(ctx, updated!);
    }
  }
}
