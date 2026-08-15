import { Bot } from "grammy";
import { BOT_TOKEN, ADMIN_TELEGRAM_ID } from "./lib/config";
import { getSession, States } from "./lib/session";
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

const isAdmin = (ctx: MyContext) => !!ctx.from && BigInt(ctx.from.id) === ADMIN_TELEGRAM_ID;
bot.filter(isAdmin, adminComposer);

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
