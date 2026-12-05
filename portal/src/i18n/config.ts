export const defaultLocale = "en";
export const locales = ["en"] as const;
export const localeCookieName = "NEXT_LOCALE";

export type AppLocale = (typeof locales)[number];
