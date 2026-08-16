import { Composer, InlineKeyboard } from "grammy";
import { Account } from "@prisma/client";
import { MyContext } from "../types";
import { prisma } from "../lib/prisma";
import { setState, States } from "../lib/session";
import { getOwnerContactButton } from "../lib/settings";
import { TARIFF_KEYS, TARIFF_LABELS, TARIFF_PRICE_FIELD, TARIFF_DAYS, TariffKey, addDays } from "../lib/tariff";

export const memberComposer = new Composer<MyContext>();

async function showTariffs(ctx: MyContext, account: Account) {
  const keyboard = new InlineKeyboard();
  let any = false;
  for (const key of TARIFF_KEYS) {
    const price = account[TARIFF_PRICE_FIELD[key]];
    if (price === null || price === undefined) continue;
    any = true;
    keyboard.text(`${TARIFF_LABELS[key]} — ${price.toLocaleString("uz-UZ")} so'm`, `member:tariff:${account.id}:${key}`).row();
  }
  if (!any) {
    await ctx.reply("❌ Bu account uchun hozircha tariflar belgilanmagan. Keyinroq urinib ko'ring.");
    return;
  }
  keyboard.text("📋 Mening obunalarim", "member:my_subscriptions");
  await ctx.reply(`💼 <b>${account.groupTitle ?? account.login}</b> guruhiga a'zolik tariflarini tanlang:`, {
    parse_mode: "HTML",
    reply_markup: keyboard,
  });
}

// Global, works for any Telegram user regardless of whether they own an account — a
// customer may have paid several different account owners for several different groups.
// Deliberately has no platformExpiry/isActive gate: that check belongs only to account
// owners (see handlers/owner.ts), never to customers looking up their own subscriptions.
async function sendMySubscriptions(ctx: MyContext) {
  const memberTgId = BigInt(ctx.from!.id);
  const memberships = await prisma.member.findMany({
    where: { memberTgId, status: "active" },
    include: { account: true },
    orderBy: { expiresAt: "asc" },
  });

  if (memberships.length === 0) {
    await ctx.reply("📋 Sizda hozircha faol obuna yo'q.");
    return;
  }

  const lines = memberships.map((m) => {
    const label = TARIFF_LABELS[m.tariff as TariffKey] ?? m.tariff;
    const expiry = m.expiresAt ? m.expiresAt.toLocaleDateString("uz-UZ") : "-";
    return `📌 <b>${m.account.groupTitle ?? m.account.login}</b> — ${label}\n⏰ Tugash sanasi: ${expiry}`;
  });

  await ctx.reply(`📋 <b>Sizning faol obunalaringiz:</b>\n\n${lines.join("\n\n")}`, { parse_mode: "HTML" });
}

memberComposer.command("obunam", sendMySubscriptions);

memberComposer.callbackQuery("member:my_subscriptions", async (ctx) => {
  await ctx.answerCallbackQuery();
  await sendMySubscriptions(ctx);
});

export async function handleStartWithRef(ctx: MyContext, accountId: string) {
  const account = await prisma.account.findUnique({ where: { id: accountId } });
  if (!account || !account.isActive) {
    await ctx.reply("❌ Ushbu silka noto'g'ri yoki faol emas.");
    return;
  }
  await showTariffs(ctx, account);
}

memberComposer.callbackQuery(/^member:tariff:(.+):(daily|weekly|monthly|yearly)$/, async (ctx) => {
  const [, accountId, tariffRaw] = ctx.match;
  const tariff = tariffRaw as TariffKey;
  const account = await prisma.account.findUnique({ where: { id: accountId } });
  await ctx.answerCallbackQuery();
  if (!account || !account.isActive) {
    await ctx.reply("❌ Bu account endi mavjud emas.");
    return;
  }
  const price = account[TARIFF_PRICE_FIELD[tariff]];
  if (price === null || price === undefined) {
    await ctx.reply("❌ Bu tarif endi mavjud emas.");
    return;
  }
  if (!account.cardNumber) {
    await ctx.reply("❌ Karta raqami hali belgilanmagan. Iltimos keyinroq urinib ko'ring.");
    return;
  }

  const tgId = BigInt(ctx.from.id);
  await setState(tgId, States.AWAITING_RECEIPT, { accountId: account.id, tariff, price });
  await ctx.reply(
    [
      `💳 To'lov uchun karta: <code>${account.cardNumber}</code>`,
      `💰 Summa: ${price.toLocaleString("uz-UZ")} so'm (${TARIFF_LABELS[tariff]})`,
      "",
      "To'lovni amalga oshirgach, chek (skrinshot) rasmini shu yerga yuboring.",
    ].join("\n"),
    {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard().text("✅ To'lov qildim, chek yuboraman", "member:pay_hint"),
    }
  );
});

memberComposer.callbackQuery("member:pay_hint", async (ctx) => {
  await ctx.answerCallbackQuery();
  await ctx.reply("📸 Iltimos, to'lov chekini rasm (screenshot) ko'rinishida yuboring.");
});

export async function handleReceiptPhoto(ctx: MyContext) {
  const tgId = BigInt(ctx.from!.id);
  const tempData = (ctx.dbSession.tempData as { accountId?: string; tariff?: TariffKey; price?: number } | null) || {};
  const { accountId, tariff, price } = tempData;

  if (!accountId || !tariff || price === undefined) {
    await setState(tgId, null);
    await ctx.reply("❌ Xatolik yuz berdi. Iltimos referal silka orqali qaytadan boshlang.");
    return;
  }

  const account = await prisma.account.findUnique({ where: { id: accountId } });
  if (!account || !account.isActive) {
    await setState(tgId, null);
    await ctx.reply("❌ Bu account endi mavjud emas.");
    return;
  }

  const photos = ctx.message?.photo;
  const fileId = photos?.[photos.length - 1]?.file_id;
  if (!fileId) return;

  const member = await prisma.member.create({
    data: {
      accountId: account.id,
      memberTgId: tgId,
      memberUsername: ctx.from!.username ?? null,
      tariff,
      price,
      status: "pending",
      receiptFileId: fileId,
    },
  });

  await setState(tgId, null);
  await ctx.reply("✅ Chekingiz yuborildi, tasdiqlanishini kuting. Tasdiqlangach sizga xabar beramiz.");

  const caption = [
    "🧾 <b>Yangi to'lov cheki</b>",
    `👤 Mijoz: ${ctx.from!.username ? "@" + ctx.from!.username : ctx.from!.first_name}`,
    `🆔 ID: ${tgId}`,
    `📦 Tarif: ${TARIFF_LABELS[tariff]}`,
    `💰 Summa: ${price.toLocaleString("uz-UZ")} so'm`,
  ].join("\n");

  try {
    await ctx.api.sendPhoto(Number(account.ownerTgId), fileId, {
      caption,
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard()
        .text("✅ Tasdiqlash", `confirm:${member.id}`)
        .text("❌ Rad etish", `reject:${member.id}`),
    });
  } catch (err) {
    console.error("Failed to forward receipt to owner:", err);
  }
}

memberComposer.callbackQuery(/^confirm:(.+)$/, async (ctx) => {
  const memberId = ctx.match[1];
  const member = await prisma.member.findUnique({ where: { id: memberId }, include: { account: true } });
  if (!member) {
    await ctx.answerCallbackQuery({ text: "Topilmadi" });
    return;
  }
  if (BigInt(ctx.from.id) !== member.account.ownerTgId) {
    await ctx.answerCallbackQuery({ text: "Sizga tegishli emas", show_alert: true });
    return;
  }
  if (member.status !== "pending") {
    await ctx.answerCallbackQuery({ text: "Allaqachon ko'rib chiqilgan" });
    return;
  }
  if (!member.account.groupId) {
    await ctx.answerCallbackQuery({ text: "Avval guruhni ulang!", show_alert: true });
    return;
  }

  // Atomic conditional update prevents double-processing if both buttons are tapped fast.
  const updateResult = await prisma.member.updateMany({
    where: { id: member.id, status: "pending" },
    data: { status: "active", expiresAt: addDays(new Date(), TARIFF_DAYS[member.tariff as TariffKey]) },
  });
  if (updateResult.count === 0) {
    await ctx.answerCallbackQuery({ text: "Allaqachon ko'rib chiqilgan" });
    return;
  }

  await ctx.answerCallbackQuery({ text: "Tasdiqlandi" });

  // A member who previously expired and was kicked stays on Telegram's banned list
  // until explicitly unbanned — clear that before issuing a fresh invite link, otherwise
  // the new link admits them to the join screen but Telegram silently blocks the join.
  try {
    await ctx.api.unbanChatMember(Number(member.account.groupId), Number(member.memberTgId), {
      only_if_banned: true,
    });
  } catch (err) {
    console.error(`Failed to pre-clear ban status for member ${member.memberTgId}:`, err);
  }

  let inviteLink: string | null = null;
  let inviteLinkError: string | null = null;
  try {
    // No expire_date: member_limit: 1 alone is enough to make this a genuine one-time
    // link, and Telegram closes it automatically after the first join. (If a time limit
    // is ever added, expire_date must be a Unix timestamp in SECONDS, not milliseconds —
    // Math.floor(Date.now() / 1000) + ..., never Date.now() directly.)
    const link = await ctx.api.createChatInviteLink(Number(member.account.groupId), { member_limit: 1 });
    inviteLink = link.invite_link;
  } catch (err: any) {
    inviteLinkError = err?.description || err?.message || "noma'lum xato";
    console.error("Failed to create invite link:", err);
  }

  if (inviteLink) {
    await ctx.api.sendMessage(
      Number(member.memberTgId),
      `✅ To'lovingiz tasdiqlandi!\n\nGuruhga qo'shilish uchun havola (bir martalik):\n${inviteLink}`
    );
  } else {
    const ownerButton = await getOwnerContactButton(ctx.api, member.account.ownerTgId);
    await ctx.api.sendMessage(
      Number(member.memberTgId),
      "✅ To'lovingiz tasdiqlandi, lekin guruhga qo'shishda texnik xatolik yuz berdi.\n\n" +
        "Iltimos, quyidagi tugma orqali account egasiga yozing — u sizni qo'lda guruhga qo'shadi.",
      { reply_markup: ownerButton }
    );

    try {
      await ctx.api.sendMessage(
        Number(member.account.ownerTgId),
        `⚠️ Mijoz (${member.memberTgId}) to'lov qildi, lekin guruhga avtomatik qo'shishda xatolik chiqdi. Iltimos uni qo'lda guruhga qo'shing.\n\nXato: ${inviteLinkError}`
      );
    } catch (notifyErr) {
      console.error(`Failed to notify owner ${member.account.ownerTgId} about invite link failure:`, notifyErr);
    }
  }

  try {
    await ctx.editMessageCaption({
      caption: `${ctx.callbackQuery.message?.caption ?? ""}\n\n✅ Tasdiqlandi`,
    });
    await ctx.editMessageReplyMarkup({ reply_markup: undefined });
  } catch {
    // message may be too old to edit; safe to ignore
  }
});

memberComposer.callbackQuery(/^reject:(.+)$/, async (ctx) => {
  const memberId = ctx.match[1];
  const member = await prisma.member.findUnique({ where: { id: memberId }, include: { account: true } });
  if (!member) {
    await ctx.answerCallbackQuery({ text: "Topilmadi" });
    return;
  }
  if (BigInt(ctx.from.id) !== member.account.ownerTgId) {
    await ctx.answerCallbackQuery({ text: "Sizga tegishli emas", show_alert: true });
    return;
  }
  if (member.status !== "pending") {
    await ctx.answerCallbackQuery({ text: "Allaqachon ko'rib chiqilgan" });
    return;
  }

  const updateResult = await prisma.member.updateMany({
    where: { id: member.id, status: "pending" },
    data: { status: "rejected" },
  });
  if (updateResult.count === 0) {
    await ctx.answerCallbackQuery({ text: "Allaqachon ko'rib chiqilgan" });
    return;
  }

  await ctx.answerCallbackQuery({ text: "Rad etildi" });
  await ctx.api.sendMessage(
    Number(member.memberTgId),
    "❌ To'lovingiz rad etildi. Savol bo'lsa, account egasiga murojaat qiling."
  );

  try {
    await ctx.editMessageCaption({
      caption: `${ctx.callbackQuery.message?.caption ?? ""}\n\n❌ Rad etildi`,
    });
    await ctx.editMessageReplyMarkup({ reply_markup: undefined });
  } catch {
    // message may be too old to edit; safe to ignore
  }
});
