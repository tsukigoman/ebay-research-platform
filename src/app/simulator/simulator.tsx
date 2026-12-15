"use client";

import { useState } from "react";
import Link from "next/link";
import { ProductForm, emptyForm } from "@/components/product-form";
import type { SettingsBundle } from "@/lib/types";

export function Simulator({ bundle }: { bundle: SettingsBundle }) {
  const [key, setKey] = useState(0);
  const [saved, setSaved] = useState(false);
  return (
    <div className="mx-auto max-w-6xl p-6">
      {saved && (
        <div className="mb-4 rounded-lg border border-positive/30 bg-positive/10 px-4 py-2.5 text-sm text-positive">
          「保存した商品」に保存しました。{" "}
          <Link href="/" className="underline">
            一覧を見る
          </Link>
        </div>
      )}
      <ProductForm
        key={key}
        bundle={bundle}
        initial={emptyForm(bundle)}
        layout="split"
        submitLabel="「保存した商品」に保存"
        onSaved={() => {
          setSaved(true);
          setKey((k) => k + 1);
        }}
      />
    </div>
  );
}
