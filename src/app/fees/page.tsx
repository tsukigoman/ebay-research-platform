import { PageHeader } from "@/components/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { EBAY_FEE_ITEMS, MONEY_ITEMS } from "@/lib/fee-guide";
import { calculateManual, PRACTICE_EXAMPLE } from "@/lib/manual-calc";
import { cn, usd, yen } from "@/lib/utils";
import { CategoryTable } from "./category-table";
import { ManualCalculator } from "./manual-calculator";

const SECTIONS = [
  ["items", "商品ごとのお金"],
  ["flow", "お金の流れ"],
  ["fees", "手数料の内訳"],
  ["example", "100ドルの例"],
  ["categories", "カテゴリー一覧"],
  ["payoneer", "Payoneer の為替"],
  ["calc", "自分の数字で計算"],
] as const;

const FLOW = [
  ["01", "お客さまが払う", "商品代＋送料＋税"],
  ["02", "eBay で引かれる", "税を除いて、手数料などを引く"],
  ["03", "Payoneer へ", "残ったお金がドルで入る"],
  ["04", "日本の銀行へ", "出金するときに円に換える"],
  ["05", "利益を確認", "銀行に入った額 − 仕入れ − 送料 − そのほかの費用"],
] as const;

export default function FeesPage() {
  const ex = PRACTICE_EXAMPLE;
  const r = calculateManual(ex);
  const feeBase = r.fvfUsd + r.fixedFeeUsd + r.intlFeeUsd + r.adFeeUsd;
  const exampleRows: [string, string, string, boolean?][] = [
    ["商品代＋送料", `${ex.priceUsd}＋${ex.buyerShippingUsd}`, usd(r.salesUsd)],
    ["落札手数料", `${ex.priceUsd}×${ex.fvfRate}%`, `−${usd(r.fvfUsd)}`],
    ["注文の固定手数料", "10ドル超の注文", `−${usd(r.fixedFeeUsd)}`],
    ["海外決済手数料", `${ex.priceUsd}×${ex.intlFeeRate}%`, `−${usd(r.intlFeeUsd)}`],
    ["広告費", `${ex.priceUsd}×${ex.adRate}%`, `−${usd(r.adFeeUsd)}`],
    ["手数料にかかる消費税", `${feeBase.toFixed(2)}×${ex.feeTaxRate}%（セント単位に丸め）`, `−${usd(r.feeTaxUsd)}`],
    ["eBay から受け取る額", `${r.salesUsd}−${r.ebayDeductionsUsd.toFixed(2)}`, usd(r.payoutUsd), true],
    ["Payoneer で円に換えた額", `${r.payoutUsd}×${ex.appliedRate}円`, `約${yen(r.convertedJpy)}`],
    ["仕入れ", "練習用", `−${yen(ex.purchaseJpy)}`],
    ["海外送料", "練習用", `−${yen(ex.intlShippingJpy)}`],
    ["梱包費", "練習用", `−${yen(ex.packagingJpy)}`],
    ["残る利益", `${r.convertedJpy.toLocaleString("ja-JP", { maximumFractionDigits: 3 })}−${r.costsJpy.toLocaleString("ja-JP")}`, `約${yen(r.profitJpy)}`, true],
  ];

  return (
    <>
      <div className="print:hidden">
        <PageHeader title="手数料ガイド・計算" description="1 個売れたら、どこで何円引かれて、いくら残るか" />
      </div>
      <nav className="sticky top-0 z-10 flex gap-1 overflow-x-auto border-b bg-background/90 px-6 py-2 text-xs backdrop-blur print:hidden">
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="shrink-0 rounded-md px-2.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            {label}
          </a>
        ))}
      </nav>
      <div className="mx-auto max-w-5xl space-y-6 p-6">
        <Card id="items" className="scroll-mt-14 print:hidden">
          <CardHeader
            title="商品ごとの利益に出てくるお金"
            description="つまずきやすいのは「送料」。お客さまからいただく送料は入ってくるお金、配送会社に払う送料は出ていくお金で、金額が同じとは限りません。「送料無料」で出品しても、配送会社には当然お金を払います。"
          />
          <Table
            head={["項目", "どんなお金？", "数字はどこから？"]}
            rows={MONEY_ITEMS.map((m) => [
              <span key="i" className={cn("font-medium", m.inflow ? "text-positive" : undefined)}>
                {m.inflow ? "＋ " : "− "}
                {m.item}
              </span>,
              m.what,
              m.source,
            ])}
          />
        </Card>

        <Card id="flow" className="scroll-mt-14 print:hidden">
          <CardHeader title="1. お金はこう流れてくる" />
          <div className="space-y-4 p-5">
            <ol className="grid gap-2 sm:grid-cols-5">
              {FLOW.map(([n, t, d]) => (
                <li key={n} className="rounded-lg border bg-muted/30 p-3">
                  <div className="font-mono text-[10px] font-semibold text-accent">{n}</div>
                  <div className="mt-0.5 text-[13px] font-medium">{t}</div>
                  <div className="mt-1 text-[11px] text-muted-foreground">{d}</div>
                </li>
              ))}
            </ol>
            <ul className="list-disc space-y-1.5 pl-5 text-xs text-muted-foreground">
              <li>お客さまが払う税（売上税など）は eBay が預かって納めてくれるので、自分の売上には入れません。</li>
              <li>仕入れや送料は先に出ていくのに、売上が銀行に入るのはあと。最初のうちは、手元の資金に少し余裕を持っておくと安心です。</li>
              <li>eBay から Payoneer への送金は無料です。銀行に出金するときの費用は、Payoneer の画面で確かめましょう。</li>
            </ul>
            <div className="rounded-lg border p-4 text-xs">
              <div className="mb-1.5 font-medium">売れたあとは、画面の「実際の金額」で確かめる</div>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>Seller Hub の Payments で、その注文で引かれた手数料と残った金額を見ます。</li>
                <li>Payoneer に入った金額と見比べます。</li>
                <li>円に換えたときのレートと銀行に入った金額を記録して、仕入れや送料を引きます（下の計算欄の「販売後」）。</li>
                <li>手数料の請求書（Tax Invoice）は Payments → Reports → Tax Invoices から見られます。</li>
              </ol>
            </div>
          </div>
        </Card>

        <Card id="fees" className="scroll-mt-14 print:hidden">
          <CardHeader title="2. eBay で引かれるお金、ひとつずつ" description="このアプリの利益計算にも、すべて入っています（ストアの月額だけは月の利益から引きます）" />
          <Table head={["費用", "どうかかる？", "ひとこと"]} rows={EBAY_FEE_ITEMS.map((f) => [<span key="f" className="font-medium">{f.fee}</span>, f.how, f.note])} />
          <div className="space-y-1.5 border-t px-5 py-3 text-[11px] text-muted-foreground">
            <p>このほか、無料枠を超えた出品の手数料や、評価が下がったときの追加料率などがかかる場合もあります。自分の明細に出てきたら足してください。</p>
            <p>
              手数料にかかる消費税（JCT）は、本則課税なら eBay の Tax Invoice をもとに仕入税額控除できます。設定で「消費税還付」をオンにしていると、利益計算では仕入れ分と合わせて還付見込みに入ります。
            </p>
            <p>
              このアプリでは、広告費も落札手数料と同じく「税込みの合計」にかかるものとして少し多めに見積もっています。
            </p>
          </div>
        </Card>

        <Card id="example" className="scroll-mt-14 print:hidden">
          <CardHeader
            title="3. 100 ドルの商品で、実際に引いてみる"
            description={`条件：商品100ドル・送料0ドル・税0ドル、Starter の一般カテゴリー ${ex.fvfRate}%、海外決済 ${ex.intlFeeRate}%、広告 ${ex.adRate}%（例）、手数料にかかる消費税 ${ex.feeTaxRate}%`}
          />
          <table className="w-full text-xs">
            <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
              <tr>
                <th className="px-5 py-2 text-left font-medium">段階</th>
                <th className="px-5 py-2 text-left font-medium">計算</th>
                <th className="px-5 py-2 text-right font-medium">金額</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {exampleRows.map(([a, b, c, strong]) => (
                <tr key={a} className={cn(strong && "bg-muted/30 font-medium")}>
                  <td className="px-5 py-2">{a}</td>
                  <td className="px-5 py-2 font-mono text-muted-foreground">{b}</td>
                  <td className={cn("px-5 py-2 text-right font-mono tabular-nums", a === "残る利益" && "text-positive")}>{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t px-5 py-3 text-[11px] text-muted-foreground">
            100 ドルで売れても、手元に残るのは約 {yen(Math.round(r.profitJpy / 100) * 100)}。156.8 円は「1 ドル 160 円から両替費用 2% を引いた」練習用のレートです。
          </p>
        </Card>

        <Card id="categories" className="scroll-mt-14 print:hidden">
          <CardHeader
            title="4. カテゴリーごとの手数料"
            description="eBay.com の落札手数料の料率（100 ドル前後の商品）。固定手数料・海外決済・広告・消費税は含みません。「Basic 以上」は Basic／Premium／Anchor／Enterprise。料率が低いからといって、違うカテゴリーに出品するのは NG です。"
          />
          <div className="space-y-3 p-5">
            <CategoryTable />
            <p className="text-[11px] text-muted-foreground">
              「プロファイルに追加」を押すと、その料率で手数料プロファイル（固定 $0.30／$0.40・海外決済 1.35%）を作り、商品ごとに選べるようになります（設定 → 手数料プロファイルで確認・変更）。
            </p>
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
              <div className="font-medium">高い商品・スニーカー・時計などは料率が変わります</div>
              <p className="mt-1 text-muted-foreground">
                高額品（時計・バッグ・ジュエリー・地金など）や 150 ドル以上の指定スニーカーは、金額によって料率が変わります。こうした商品は eBay 公式の料金表で計算した金額を使ってください。ストアを契約していない場合は未契約用の料金表です。細かいカテゴリーの例外も公式の料金表で確かめましょう。
              </p>
            </div>
          </div>
        </Card>

        <Card id="payoneer" className="scroll-mt-14 print:hidden">
          <CardHeader title="5. Payoneer の両替は「2%」で見積もる" />
          <div className="space-y-2 p-5 text-xs">
            <p>
              両替の費用は 2% として計算します。1 ドル 160 円なら、<span className="font-mono">160 × 0.98 ＝ 156.8 円</span>です。
            </p>
            <p className="text-muted-foreground">
              このアプリの利益計算では、設定の「計算用の固定レート」で円に換えたあと、「Payoneer 手数料（%）」を引いています。実際の費用は通貨・出金先・アカウントの条件で変わります。出金前の確認画面に実際のレートと受け取る円の金額が出るので、そこで確かめましょう。
            </p>
          </div>
        </Card>

        <Card id="calc" className="scroll-mt-14 print:border-0 print:shadow-none">
          <CardHeader title="6. 自分の数字で計算する" description="販売前は料率で見積もり、販売後は明細の金額に切り替えてください" />
          <div className="p-5">
            <ManualCalculator />
          </div>
        </Card>
      </div>
    </>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-5 py-2 text-left font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={cn("px-5 py-2 align-top", j > 0 && "text-muted-foreground")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
