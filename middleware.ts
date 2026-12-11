import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let response = NextResponse.next({ request });
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const needsLogin = ["/dashboard", "/games/new", "/admin"].some((p) => request.nextUrl.pathname.startsWith(p));
  if (!needsLogin) {
    // Public pages only need the session cookie kept fresh. getSession reads the cookie and calls
    // Supabase only when the token has expired, instead of a round trip to Supabase Auth on every
    // request. Pages that show who is signed in still check with getUser().
    await supabase.auth.getSession();
    return response;
  }

  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    const login = request.nextUrl.clone();
    login.pathname = "/signin";
    login.search = `?returnTo=${encodeURIComponent(request.nextUrl.pathname)}`;
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|img/|favicon.ico).*)"],
};
