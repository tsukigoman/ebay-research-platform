"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ExternalLink, Plus, Search, Sparkles, Upload, X } from "lucide-react";
import { generateListingDraft, publishListing, pushListingDraft, saveListingDraft, searchEbayCategories } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { draftProblems, parseAspects, parseNames, type Aspect } from "@/lib/listing-rules";
import type { ProductRow } from "@/lib/types";
import { usd } from "@/lib/utils";

export type DraftView = {
  titleEn: string;
  descriptionEn: string;
  aspectsJson: string;
  requiredAspectsJson: string;
  categoryId: string | null;
  categoryName: string | null;
  conditionNote: string | null;
  imageUrls: string;
  quantity: number;
  offerId: string | null;
  listingId: string | null;
  state: "editing" | "drafted" | "published";
  lastError: string | null;
  aiModel: string | null;
};

const STATE_LABEL = { editing: "作成中（eBay にはまだ送っていません）", drafted: "eBay に下書き保存済み（未公開）", published: "eBay に公開済み" };

/** 商品の詳細：出品の準備（英語の出品文 → eBay に下書き保存 → 出品OK） */
export function ListingPanel({ r, draft, setupProblems }: { r: ProductRow; draft: DraftView | undefined; setupProblems: string[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const priceUsd = r.ebay.priceUsd + r.ebay.shippingUsd;

  const act = (fn: () => Promise<{ error?: string } | void>, done?: string) =>
    start(async () => {
      setError(null);
      setInfo(null);
      const res = await fn();
      if (res && res.error) setError(res.error);
      else if (done) setInfo(done);
    });

  if (r.status !== "profit_ok" && !draft) return null;

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">出品の準備</span>
        {draft && <Badge tone={draft.state === "published" ? "positive" : draft.state === "drafted" ? "accent" : "neutral"}>{STATE_LABEL[draft.state]}</Badge>}
      </div>
      {setupProblems.length > 0 && (
        <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-warning">
          eBay に送るには設定が必要です：{setupProblems.join("・")}{" "}
          <Link href="/settings#ebay-sell" className="underline">
            設定を開く
          </Link>
        </div>
      )}
      {!draft ? (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground">
            AI が eBay の同じ商品の出品を参考に、英語のタイトル・説明文・商品情報（Item specifics）を作ります（1回 約1〜3円）。作った内容は確認・修正してから eBay に送ります。
          </p>
          <div className="flex gap-2">
            <Button size="sm" disabled={pending} onClick={() => act(() => generateListingDraft(r.id), "作成しました。内容を確認してください")}>
              <Sparkles className="size-3.5" />
              {pending ? "作成中…" : "AI で英語の出品文を作る"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                act(() =>
                  saveListingDraft(r.id, {
                    titleEn: "",
                    descriptionEn: "",
                    aspects: [{ name: "Brand", value: "" }],
                    categoryId: null,
                    categoryName: null,
                    conditionNote: null,
                    imageUrls: "",
                    quantity: 1,
                  }),
                )
              }
            >
              自分で書く
            </Button>
          </div>
        </div>
      ) : (
        <DraftEditor key={JSON.stringify(draft)} r={r} draft={draft} priceUsd={priceUsd} pending={pending} act={act} canSend={setupProblems.length === 0} />
      )}
      {error && <div className="text-negative">{error}</div>}
      {!error && draft?.lastError && <div className="text-negative">前回のエラー：{draft.lastError}</div>}
      {info && <div className="text-positive">{info}</div>}
    </div>
  );
}

function DraftEditor({
  r,
  draft,
  priceUsd,
  pending,
  act,
  canSend,
}: {
  r: ProductRow;
  draft: DraftView;
  priceUsd: number;
  pending: boolean;
  act: (fn: () => Promise<{ error?: string } | void>, done?: string) => void;
  canSend: boolean;
}) {
  const [title, setTitle] = useState(draft.titleEn);
  const [desc, setDesc] = useState(draft.descriptionEn);
  const [aspects, setAspects] = useState<Aspect[]>(parseAspects(draft.aspectsJson));
  const [cat, setCat] = useState<{ id: string; name: string | null }>({ id: draft.categoryId ?? "", name: draft.categoryName });
  const [catQ, setCatQ] = useState("");
  const [catList, setCatList] = useState<{ id: string; name: string; path: string }[] | null>(null);
  const [cond, setCond] = useState(draft.conditionNote ?? "");
  const [images, setImages] = useState(draft.imageUrls);
  const [qty, setQty] = useState(String(draft.quantity));
  const required = parseNames(draft.requiredAspectsJson);
  const published = draft.state === "published";

  const form = () => ({
    titleEn: title,
    descriptionEn: desc,
    aspects,
    categoryId: cat.id || null,
    categoryName: cat.name,
    conditionNote: cond || null,
    imageUrls: images,
    quantity: Number(qty) || 1,
  });
  const dirty =
    title !== draft.titleEn ||
    desc !== draft.descriptionEn ||
    JSON.stringify(aspects) !== JSON.stringify(parseAspects(draft.aspectsJson)) ||
    cat.id !== (draft.categoryId ?? "") ||
    cond !== (draft.conditionNote ?? "") ||
    images !== draft.imageUrls ||
    qty !== String(draft.quantity);
  const problems = draftProblems({
    titleEn: title,
    descriptionEn: desc,
    categoryId: cat.id || null,
    imageUrls: images,
    aspects,
    requiredAspects: required,
    priceUsd,
    quantity: Number(qty) || 0,
  });
  const setAspect = (i: number, k: keyof Aspect, v: string) => setAspects((a) => a.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  return (
    <div className="flex flex-col gap-3">
      <Field label={`英語タイトル（${title.length}/80）`}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={published} className={title.length > 80 ? "border-negative" : undefined} />
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="販売価格（送料込み）" hint="保存した商品の eBay 価格を使います">
          <div className="flex h-9 items-center font-mono font-semibold">{usd(priceUsd)}</div>
        </Field>
        <Field label="数量">
          <Input type="number" min={1} max={10} value={qty} onChange={(e) => setQty(e.target.value)} disabled={published} />
        </Field>
        <Field label="状態">
          <div className="flex h-9 items-center">{r.condition === "new" ? "新品（New）" : "中古（Used）"}</div>
        </Field>
      </div>

      <Field label="カテゴリ" hint={cat.id ? `${cat.name ?? ""}（ID ${cat.id}）` : "未選択"}>
        {!published && (
          <div className="flex gap-2">
            <Input value={catQ} onChange={(e) => setCatQ(e.target.value)} placeholder="英語で検索（例: pokemon booster box）" />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending || !catQ.trim()}
              onClick={() =>
                act(async () => {
                  const res = await searchEbayCategories(catQ);
                  if (res.error) return res;
                  setCatList(res.items ?? []);
                })
              }
            >
              <Search className="size-3.5" />
            </Button>
          </div>
        )}
      </Field>
      {catList && (
        <ul className="flex flex-col gap-1 rounded-md border p-2">
          {catList.length === 0 && <li className="text-muted-foreground">見つかりませんでした</li>}
          {catList.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="text-left text-accent hover:underline"
                onClick={() => {
                  setCat({ id: c.id, name: c.path });
                  setCatList(null);
                }}
              >
                {c.path}（{c.id}）
              </button>
            </li>
          ))}
        </ul>
      )}

      <div>
        <div className="mb-1 text-[11px] font-medium text-muted-foreground">商品情報（Item specifics）{required.length > 0 && "　＊は必須"}</div>
        <div className="flex flex-col gap-1">
          {aspects.map((a, i) => (
            <div key={i} className="flex gap-1">
              <Input
                value={a.name}
                onChange={(e) => setAspect(i, "name", e.target.value)}
                className="h-8 w-40 text-xs"
                disabled={published}
                placeholder="項目（例: Brand）"
              />
              <Input
                value={a.value}
                onChange={(e) => setAspect(i, "value", e.target.value)}
                className={`h-8 flex-1 text-xs ${required.includes(a.name) && !a.value.trim() ? "border-negative" : ""}`}
                disabled={published}
                placeholder={required.includes(a.name) ? "＊必須" : "値"}
              />
              {!published && (
                <button type="button" className="px-1 text-muted-foreground hover:text-negative" onClick={() => setAspects((x) => x.filter((_, j) => j !== i))}>
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          {!published && (
            <button type="button" className="inline-flex items-center gap-1 self-start text-accent hover:underline" onClick={() => setAspects((x) => [...x, { name: "", value: "" }])}>
              <Plus className="size-3" />
              項目を追加
            </button>
          )}
        </div>
      </div>

      <Field label="説明文（英語）" hint="空行で段落、「- 」で始まる行は箇条書きになります">
        <Textarea rows={8} value={desc} onChange={(e) => setDesc(e.target.value)} disabled={published} />
      </Field>
      {r.condition === "used" && (
        <Field label="中古の状態の説明（英語）">
          <Input value={cond} onChange={(e) => setCond(e.target.value)} disabled={published} />
        </Field>
      )}
      <Field
        label="画像の URL（1行に1つ・https）"
        hint="仕入れ先のお店の画像は著作権の問題があるので使わないでください。自分で撮った写真か、メーカーが使用を許可している画像を使います"
      >
        <Textarea rows={3} value={images} onChange={(e) => setImages(e.target.value)} disabled={published} placeholder="https://…/photo1.jpg" />
      </Field>

      {!published && problems.length > 0 && (
        <ul className="list-disc pl-4 text-warning">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      {published ? (
        draft.listingId && (
          <a href={`https://www.ebay.com/itm/${draft.listingId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
            <ExternalLink className="size-3" />
            eBay の出品ページを開く（{draft.listingId}）
          </a>
        )
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={pending || !dirty} onClick={() => act(() => saveListingDraft(r.id, form()), "保存しました")}>
            保存
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => {
              if (dirty && !window.confirm("今の内容を AI が作り直した内容で置き換えます。よろしいですか？")) return;
              act(() => generateListingDraft(r.id), "作り直しました");
            }}
          >
            <Sparkles className="size-3.5" />
            AI で作り直す
          </Button>
          <Button
            size="sm"
            disabled={pending || problems.length > 0 || !canSend || r.status !== "profit_ok"}
            title={r.status !== "profit_ok" ? "「利益OK」の商品だけ送れます" : undefined}
            onClick={() =>
              act(async () => {
                if (dirty) await saveListingDraft(r.id, form());
                return pushListingDraft(r.id);
              }, "eBay に下書き保存しました（まだ公開されていません）")
            }
          >
            <Upload className="size-3.5" />
            eBay に下書き保存
          </Button>
          {draft.state === "drafted" && !dirty && (
            <Button
              size="sm"
              className="bg-positive text-white hover:bg-positive/90"
              disabled={pending}
              onClick={() => {
                if (
                  !window.confirm(
                    `この商品を eBay に公開します（${usd(priceUsd)}・数量 ${draft.quantity}）。\n公開する前に、今の為替・価格で利益を計算し直します。\n\n仕入れ先の在庫と価格を確認しましたか？`,
                  )
                )
                  return;
                act(() => publishListing(r.id), "eBay に公開しました。状態を「出品中」にしました");
              }}
            >
              出品OK（eBay に公開）
            </Button>
          )}
        </div>
      )}
      {draft.aiModel && !published && <p className="text-[10px] text-muted-foreground">AI（{draft.aiModel}）が作った文章です。事実と違う点がないか必ず確認してください。</p>}
    </div>
  );
}
