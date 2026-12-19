"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { APP_RELEASED, APP_VERSION } from "@/lib/version";
import { useState, useSyncExternalStore } from "react";
import { Dialog } from "radix-ui";
import {
  Bell,
  Calculator,
  LayoutList,
  Menu,
  Monitor,
  Moon,
  ReceiptText,
  Flame,
  Search,
  Settings,
  ShoppingCart,
  Smartphone,
  Sun,
  Truck,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/research", label: "自動リサーチ", icon: Search },
  { href: "/bestsellers", label: "売れ筋ベスト50", icon: Flame },
  { href: "/", label: "保存した商品", icon: LayoutList },
  { href: "/simulator", label: "利益シミュレーター", icon: Calculator },
  { href: "/fees", label: "手数料ガイド・計算", icon: ReceiptText },
  { href: "/purchase", label: "仕入れ", icon: ShoppingCart },
  { href: "/shipping", label: "入荷・発送", icon: Truck },
  { href: "/alerts", label: "監視・アラート", icon: Bell },
  { href: "/settings", label: "設定（APIキー・送料など）", icon: Settings },
  { href: "/phone", label: "スマホで開く", icon: Smartphone },
];

const subscribe = () => () => {};

function Logo() {
  return (
    <div className="flex items-center gap-2">
      <div className="grid size-7 place-items-center rounded-md bg-accent text-xs font-bold text-accent-foreground">eR</div>
      <div className="leading-tight">
        <div className="text-sm font-semibold">eBay リサーチ</div>
        <div className="text-[10px] text-muted-foreground">無在庫・利益計算</div>
      </div>
    </div>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);

  return (
    <>
      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-3 py-2.5 text-sm transition md:py-2",
                active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="flex items-center gap-1 border-t p-2">
        {(
          [
            ["light", Sun, "ライト"],
            ["dark", Moon, "ダーク"],
            ["system", Monitor, "システム"],
          ] as const
        ).map(([value, Icon, label]) => (
          <button
            key={value}
            onClick={() => setTheme(value)}
            aria-label={label}
            title={label}
            className={cn(
              "grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted",
              mounted && theme === value && "bg-muted text-foreground",
            )}
          >
            <Icon className="size-4" />
          </button>
        ))}
      </div>
      <p className="px-4 pb-3 text-[10px] text-muted-foreground" title="更新したら、この番号が新しくなっているか確認してください">
        バージョン {APP_VERSION}（{APP_RELEASED}）
      </p>
    </>
  );
}

/** PC：左の固定メニュー。スマホ（幅 768px 未満）：上のバー＋左から出るメニュー */
export function Sidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const current = NAV.find(({ href }) => (href === "/" ? pathname === "/" : pathname.startsWith(href)));

  return (
    <>
      <aside className="hidden w-56 shrink-0 flex-col border-r bg-card/60 md:flex print:hidden">
        <div className="flex h-14 items-center border-b px-4">
          <Logo />
        </div>
        <SidebarBody />
      </aside>

      <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b bg-background/90 px-2 backdrop-blur md:hidden print:hidden">
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger className="grid size-10 place-items-center rounded-md hover:bg-muted" aria-label="メニューを開く">
            <Menu className="size-5" />
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 animate-[fade-in_150ms_ease-out] bg-black/40" />
            <Dialog.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] animate-[menu-in_200ms_ease-out] flex-col border-r bg-background shadow-2xl outline-none">
              <div className="flex h-12 items-center justify-between border-b pr-2 pl-4">
                <Logo />
                <Dialog.Close className="grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-muted" aria-label="閉じる">
                  <X className="size-5" />
                </Dialog.Close>
              </div>
              <Dialog.Title className="sr-only">メニュー</Dialog.Title>
              <Dialog.Description className="sr-only">画面を選んでください</Dialog.Description>
              <SidebarBody onNavigate={() => setOpen(false)} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        <span className="truncate text-sm font-semibold">{current?.label ?? "eBay リサーチ"}</span>
      </header>
    </>
  );
}
