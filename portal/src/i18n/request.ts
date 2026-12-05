import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { localeCookieName, type AppLocale } from "./config";
import { routing } from "./routing";

const isValidLocale = (locale: string | undefined): locale is AppLocale =>
  locale !== undefined && routing.locales.includes(locale as AppLocale);

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(localeCookieName)?.value;
  const locale = isValidLocale(cookieLocale)
    ? cookieLocale
    : routing.defaultLocale;

  return {
    locale,
    messages: (await import(`@/messages/${locale}.json`)).default,
  };
});
