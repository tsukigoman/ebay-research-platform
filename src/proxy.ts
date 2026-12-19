import { NextResponse, type NextRequest } from "next/server";
import { PASSCODE_COOKIE, PASSCODE_MAX_AGE } from "@/lib/phone-access";

/**
 * スマホで開く（start-phone.bat）ときだけ働く合言葉チェック。
 * 同じ Wi-Fi の他人が API キーや商品データを見られないよう、
 * APP_PASSCODE が設定されている間は、合言葉の Cookie が無いと /phone-login に回す。
 * 通常の start.bat（この PC だけで開く）では APP_PASSCODE が無いので何もしない。
 */
export function proxy(request: NextRequest) {
  const passcode = process.env.APP_PASSCODE;
  if (!passcode) return NextResponse.next();

  const { pathname, searchParams } = request.nextUrl;
  if (pathname === "/phone-login") return NextResponse.next();

  // QR コードの URL（?pass=...）で開いたら Cookie に保存して、合言葉を URL から消す
  const fromUrl = searchParams.get("pass");
  if (fromUrl !== null) {
    const clean = request.nextUrl.clone();
    clean.searchParams.delete("pass");
    if (fromUrl !== passcode) {
      clean.pathname = "/phone-login";
      clean.search = "?error=1";
      return NextResponse.redirect(clean);
    }
    const res = NextResponse.redirect(clean);
    res.cookies.set(PASSCODE_COOKIE, passcode, { httpOnly: true, sameSite: "lax", path: "/", maxAge: PASSCODE_MAX_AGE });
    return res;
  }

  if (request.cookies.get(PASSCODE_COOKIE)?.value === passcode) return NextResponse.next();

  const login = request.nextUrl.clone();
  login.pathname = "/phone-login";
  login.search = "";
  if (request.method !== "GET") return new NextResponse("合言葉が必要です", { status: 401 });
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
