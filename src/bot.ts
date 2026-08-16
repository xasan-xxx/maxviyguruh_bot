import { Bot } from "grammy";
import { BOT_TOKEN } from "./lib/config";
import { getSession, clearState, States } from "./lib/session";
import { isAdmin, isOwner } from "./lib/auth";
import { MyContext } from "./types";
import { adminComposer } from "./handlers/admin";
import {
  ownerComposer,
  handlePlainStart,
  handleAccountCreationText,
  handleLoginText,
  handleInfoEditText,
} from "./handlers/owner";
import { memberComposer, handleStartWithRef, handleReceiptPhoto } from "./handlers/member";
import { startExpireCron } from "./cron/expireCheck";

const bot = new Bot<MyContext>(BOT_TOKEN);

// Load the Prisma-backed FSM session for every incoming update before any handler runs.
bot.use(async (ctx, next) => {
  if (ctx.from) {
    ctx.dbSession = await getSession(BigInt(ctx.from.id));
  }
  await next();
});

bot.filter((ctx) => !!ctx.from && isAdmin(ctx.from.id), adminComposer);

bot.use(ownerComposer);
bot.use(memberComposer);

bot.command("start", async (ctx) => {
  const payload = ctx.match?.toString().trim();
  if (payload && payload.startsWith("ref_")) {
    const accountId = payload.slice(4);
    await handleStartWithRef(ctx, accountId);
    return;
  }
  await handlePlainStart(ctx);
});

bot.command("help", async (ctx) => {
  const lines = [
    "🤖 <b>Bot buyruqlari</b>",
    "",
    "/start — botni ishga tushirish / asosiy panel",
    "/obunam — sotib olgan barcha faol obunalaringizni ko'rish",
    "/bekor — joriy amalni (kiritilayotgan ma'lumotni) bekor qilish",
    "/help — shu yordam xabari",
  ];
  if (ctx.dbSession.accountId) {
    lines.push(
      "",
      "👤 <b>Account egasi sifatida:</b>",
      "Asosiy paneldagi tugmalar orqali guruh ulash, narxlarni sozlash, referal silka olish va a'zolarni boshqarishingiz mumkin."
    );
  }

  if (await isAdmin(ctx.from!.id)) {
    lines.push(
      "",
      "👑 <b>Admin buyruqlari:</b>",
      "/user_&lt;login&gt;_&lt;N&gt;kun — accountga N kun qo'shish",
      "/user_&lt;login&gt;_stop — accountni o'chirish",
      "/user_&lt;login&gt;_start — accountni yoqish",
      "/accounts — barcha accountlar ro'yxati",
      "/addac_&lt;telegram_id&gt; — qo'shimcha account ochish ruxsati berish",
      "/stats — umumiy statistika",
      "/accinfo_&lt;login&gt; — bitta account haqida ma'lumot",
      "/broadcast &lt;xabar&gt; — barcha account egalariga xabar yuborish",
      "/admins — adminlar ro'yxati"
    );

    if (isOwner(ctx.from!.id)) {
      lines.push(
        "",
        "🔑 <b>Faqat bot egasi uchun:</b>",
        "/add_admin_&lt;telegram_id&gt; — yangi admin qo'shish",
        "/remove_admin_&lt;telegram_id&gt; — adminlikdan olib tashlash",
        "/admin_username — \"Admin bilan bog'lanish\" tugmalari yo'naltiriladigan username'ni o'zgartirish"
      );
    }
  }

  await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
});

// Cancels an in-progress FSM step (typing a login, a price, waiting for a receipt, ...)
// without logging an already-signed-in owner out — only state/tempData are cleared.
bot.command(["bekor", "cancel"], async (ctx) => {
  await clearState(BigInt(ctx.from!.id));
  await ctx.reply("❌ Amal bekor qilindi. /start bilan qaytadan boshlashingiz mumkin.");
});

const ACCOUNT_CREATION_STATES: string[] = [States.AWAITING_LOGIN, States.AWAITING_PASSWORD];

const LOGIN_STATES: string[] = [States.AWAITING_LOGIN_EXISTING, States.AWAITING_PASSWORD_EXISTING];

const INFO_EDIT_STATES: string[] = [
  States.AWAITING_CARD,
  States.AWAITING_PRICE_DAILY,
  States.AWAITING_PRICE_WEEKLY,
  States.AWAITING_PRICE_MONTHLY,
  States.AWAITING_PRICE_YEARLY,
];

bot.on("message:text", async (ctx) => {
  const state = ctx.dbSession.state;
  if (state && ACCOUNT_CREATION_STATES.includes(state)) {
    await handleAccountCreationText(ctx);
    return;
  }
  if (state && LOGIN_STATES.includes(state)) {
    await handleLoginText(ctx);
    return;
  }
  if (state && INFO_EDIT_STATES.includes(state)) {
    await handleInfoEditText(ctx);
    return;
  }
  // No active FSM state and not a recognized command: ignore silently.
});

bot.on("message:photo", async (ctx) => {
  if (ctx.dbSession.state === States.AWAITING_RECEIPT) {
    await handleReceiptPhoto(ctx);
  }
});

bot.catch((err) => {
  console.error("Bot error:", err.error);
});

async function main() {
  // Previous deployments hit 409 Conflict from a stale webhook/polling session — clear it first.
  await bot.api.deleteWebhook({ drop_pending_updates: true });
  await bot.init();

  startExpireCron(bot);

  console.log(`🤖 Bot started as @${bot.botInfo.username}`);
  await bot.start({
    drop_pending_updates: true,
    onStart: () => console.log("✅ Long polling started"),
  });
}

main().catch((err) => {
  console.error("Fatal error while starting bot:", err);
  process.exit(1);
});
