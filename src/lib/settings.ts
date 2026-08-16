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
