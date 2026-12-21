import { NextResponse, type NextRequest } from "next/server";

// Signed-out visitors to these areas get a real 307 to sign-in before any rendering.
// (Role checks and session validity are still enforced on the server by requireUser/requirePartner.)
const PROTECTED = ["/dashboard", "/favorites", "/profile", "/notifications", "/reservations", "/partner", "/admin"];

/**
 * Forwards the requested path (with query) to server components as `x-pathname`, so a
 * sign-in redirect can return the user to the page they asked for.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isProtected = PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isProtected && !req.cookies.get("sd_session")?.value && req.method === "GET") {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  const headers = new Headers(req.headers);
  headers.set("x-pathname", pathname + search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/|images/|favicon.ico|icon.svg).*)"],
};
