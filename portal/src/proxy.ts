import { NextResponse, type NextRequest } from "next/server";
import { PUBLIC_AUTH_ROUTES, ROUTES, SESSION_COOKIE_NAME } from "./constants";

export function proxy(req: NextRequest): NextResponse {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-pathname", req.nextUrl.pathname);

  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  const pathname = req.nextUrl.pathname;
  const isExpired = req.nextUrl.searchParams.get("expired") === "1";
  const isPublicAuth =
    PUBLIC_AUTH_ROUTES.has(pathname) ||
    pathname === ROUTES.INSPECT ||
    pathname.startsWith(`${ROUTES.INSPECT}/`);

  if (pathname === ROUTES.HOME) {
    return NextResponse.redirect(
      new URL(hasSession ? ROUTES.DASHBOARD : ROUTES.LOGIN, req.url),
    );
  }

  if (!hasSession && !isPublicAuth) {
    return NextResponse.redirect(new URL(ROUTES.LOGIN, req.url));
  }

  if (
    hasSession &&
    !isExpired &&
    (pathname === ROUTES.LOGIN || pathname === ROUTES.REGISTER)
  ) {
    return NextResponse.redirect(new URL(ROUTES.DASHBOARD, req.url));
  }

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    "/((?!api/|internal/|install\\.sh$|install\\.ps1$|downloads/|_next/static|_next/image|favicon\\.ico$|icon\\.svg$).*)",
  ],
};
