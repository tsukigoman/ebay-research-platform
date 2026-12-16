"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { APP_RELEASED, APP_VERSION } from "@/lib/version";
import { useSyncExternalStore } from "react";
import { Bell, Calculator, LayoutList, Monitor, Moon, ReceiptText, Search, Settings, ShoppingCart, Sun, Truck } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/research", label: "自動リサーチ", icon: Search },
  { href: "/", label: "保存した商品", icon: LayoutList },
  { href: "/simulator", label: "利益シミュレーター", icon: Calculator },
  { href: "/fees", label: "手数料ガイド・計算", icon: ReceiptText },
  { href: "/purchase", label: "仕入れ", icon: ShoppingCart },
  { href: "/shipping", label: "入荷・発送", icon: Truck },
  { href: "/alerts", label: "監視・アラート", icon: Bell },
  { href: "/settings", label: "設定（APIキー・送料など）", icon: Settings },
];

const subscribe = () => () => {};

export function Sidebar() {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r bg-card/60 print:hidden">
      <div className="flex h-14 items-center gap-2 border-b px-4">
        <div className="grid size-7 place-items-center rounded-md bg-accent text-xs font-bold text-accent-foreground">
          eR
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">eBay リサーチ</div>
          <div className="text-[10px] text-muted-foreground">無在庫・利益計算</div>
        </div>
      </div>
      <nav className="flex flex-1 flex-col gap-0.5 p-2">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition",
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
    </aside>
  );
}
