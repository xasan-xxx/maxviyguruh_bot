export type TariffKey = "daily" | "weekly" | "monthly" | "yearly";

export const TARIFF_DAYS: Record<TariffKey, number> = {
  daily: 1,
  weekly: 7,
  monthly: 30,
  yearly: 365,
};

export const TARIFF_LABELS: Record<TariffKey, string> = {
  daily: "📅 Kunlik",
  weekly: "📆 Haftalik",
  monthly: "🗓 Oylik",
  yearly: "📅 Yillik",
};

export const TARIFF_PRICE_FIELD: Record<TariffKey, "priceDaily" | "priceWeekly" | "priceMonthly" | "priceYearly"> = {
  daily: "priceDaily",
  weekly: "priceWeekly",
  monthly: "priceMonthly",
  yearly: "priceYearly",
};

export const TARIFF_KEYS: TariffKey[] = ["daily", "weekly", "monthly", "yearly"];

export function isTariffKey(value: string): value is TariffKey {
  return TARIFF_KEYS.includes(value as TariffKey);
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}
