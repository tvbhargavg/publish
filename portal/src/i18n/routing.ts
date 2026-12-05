import { defineRouting } from "next-intl/routing";
import { defaultLocale, localeCookieName, locales } from "./config";

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: "never",
  localeDetection: false,
  localeCookie: {
    name: localeCookieName,
  },
});
