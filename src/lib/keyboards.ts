import { InlineKeyboard } from "grammy";

export function ownerMainPanel(): InlineKeyboard {
  return new InlineKeyboard()
    .text("📌 Guruh qo'shish", "owner:add_group")
    .row()
    .text("ℹ️ Ma'lumotlarim", "owner:info")
    .row()
    .text("🔗 Silka olish", "owner:get_link")
    .row()
    .text("📋 A'zolarim", "owner:members")
    .row()
    .text("🚪 Chiqish", "owner:logout");
}

export function backToPanel(): InlineKeyboard {
  return new InlineKeyboard().text("⬅️ Orqaga", "owner:panel");
}
