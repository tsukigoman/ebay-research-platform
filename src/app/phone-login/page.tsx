import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PASSCODE_COOKIE, PASSCODE_MAX_AGE } from "@/lib/phone-access";

async function login(formData: FormData) {
  "use server";
  const passcode = process.env.APP_PASSCODE;
  const input = String(formData.get("pass") ?? "").trim().toUpperCase();
  if (!passcode) redirect("/");
  if (input !== passcode) redirect("/phone-login?error=1");
  (await cookies()).set(PASSCODE_COOKIE, passcode, { httpOnly: true, sameSite: "lax", path: "/", maxAge: PASSCODE_MAX_AGE });
  redirect("/");
}

async function ErrorNote({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!error) return null;
  return <p className="text-sm text-negative">合言葉が違います。PC の画面に出ている合言葉をもう一度確認してください。</p>;
}

export default function PhoneLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-5 px-6 py-12">
      <div className="flex items-center gap-2">
        <Smartphone className="size-5 text-accent" />
        <h1 className="text-base font-semibold">スマホで開く</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        PC の「スマホで開く」画面に出ている QR コードをカメラで読み取るか、8 文字の合言葉を入れてください。
      </p>
      <Suspense>
        <ErrorNote searchParams={searchParams} />
      </Suspense>
      <form action={login} className="flex flex-col gap-3">
        <Input
          name="pass"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="合言葉（例：AB12CD34）"
          className="h-11 text-center font-mono text-lg tracking-widest"
          required
        />
        <Button type="submit" className="h-11">
          開く
        </Button>
      </form>
    </div>
  );
}
