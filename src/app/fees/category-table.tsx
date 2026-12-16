"use client";

import { useState, useTransition } from "react";
import { Check, Plus } from "lucide-react";
import { saveFeeProfile } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { CATEGORY_FEES } from "@/lib/fee-guide";
import { cn } from "@/lib/utils";

/** カテゴリー別の落札手数料率。行から「手数料プロファイル」を作れる */
export function CategoryTable() {
  const [plan, setPlan] = useState<"starter" | "basic">("starter");
  const [done, setDone] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs print:hidden">
        <span className="text-muted-foreground">プロファイルに使うストアのプラン：</span>
        <div role="radiogroup" className="inline-flex rounded-md border p-0.5">
          {(
            [
              ["starter", "Starter（未契約も同じ）"],
              ["basic", "Basic 以上"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={plan === v}
              onClick={() => setPlan(v)}
              className={cn("rounded px-3 py-1", plan === v ? "bg-muted font-medium" : "text-muted-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-xs">
          <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">カテゴリー・対象</th>
              <th className="px-3 py-2 text-right font-medium">Starter</th>
              <th className="px-3 py-2 text-right font-medium">Basic 以上</th>
              <th className="px-3 py-2 print:hidden" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {CATEGORY_FEES.map((c) => {
              const rate = plan === "starter" ? c.starter : c.basic;
              const name = `${c.name}（${plan === "starter" ? "Starter" : "Basic以上"} ${rate}%）`;
              const isDone = done.has(name);
              return (
                <tr key={c.name}>
                  <td className="px-3 py-2">{c.name}</td>
                  <td className={cn("px-3 py-2 text-right font-mono tabular-nums", plan === "starter" && "font-semibold")}>
                    {c.starter}%
                  </td>
                  <td className={cn("px-3 py-2 text-right font-mono tabular-nums", plan === "basic" && "font-semibold")}>
                    {c.basic}%
                  </td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap print:hidden">
                    {isDone ? (
                      <span className="inline-flex items-center gap-1 text-positive">
                        <Check className="size-3.5" />
                        作成済み
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        title={`料率 ${rate}%・固定 $0.30/$0.40・海外決済 1.35% の手数料プロファイルを作ります`}
                        onClick={() =>
                          start(async () => {
                            const fd = new FormData();
                            fd.set("name", name);
                            fd.set("fvfRate", String(rate));
                            fd.set("fixedFeeLowUsd", "0.3");
                            fd.set("fixedFeeHighUsd", "0.4");
                            fd.set("intlFeeRate", "1.35");
                            await saveFeeProfile(fd);
                            setDone((s) => new Set(s).add(name));
                          })
                        }
                      >
                        <Plus className="size-3.5" />
                        プロファイルに追加
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
