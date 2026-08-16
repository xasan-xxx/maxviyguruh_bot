import { Api, InlineKeyboard } from "grammy";
import { prisma } from "./prisma";

const DEFAULT_ADMIN_USERNAME = "xasan_yarashov";

export async function getAdminUsername(): Promise<string> {
  const settings = await prisma.settings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, adminUsername: DEFAULT_ADMIN_USERNAME },
  });
  return settings.adminUsername;
}

export async function getAdminContactUrl(): Promise<string> {
  const username = await getAdminUsername();
  return `https://t.me/${username}`;
}

export async function setAdminUsername(username: string): Promise<void> {
  await prisma.settings.upsert({
    where: { id: 1 },
    update: { adminUsername: username },
    create: { id: 1, adminUsername: username },
  });
}

// Points at the account owner's own Telegram profile, not the platform admin. Prefers
// their @username (works even if the customer has never messaged them before); falls
// back to the tg://user deep link when the owner has no public username, which only
// resolves if Telegram has cached that user id on the customer's client.
export async function getOwnerContactButton(api: Api, ownerTgId: bigint): Promise<InlineKeyboard> {
  const keyboard = new InlineKeyboard();
  const fallbackUrl = `tg://user?id=${ownerTgId}`;

  try {
    const chat = await api.getChat(Number(ownerTgId));
    if ("username" in chat && chat.username) {
      keyboard.url("👤 Account egasi bilan bog'lanish", `https://t.me/${chat.username}`);
    } else {
      keyboard.url("👤 Account egasi bilan bog'lanish", fallbackUrl);
    }
  } catch {
    keyboard.url("👤 Account egasi bilan bog'lanish", fallbackUrl);
  }

  return keyboard;
}
