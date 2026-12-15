import Link from "next/link";
import { TriangleAlert } from "lucide-react";

export function FxReviewBanner({ reasons, link }: { reasons: string[]; link?: boolean }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="flex-1">
        <p className="font-medium text-foreground">為替の固定レートを見直してください</p>
        <ul className="mt-1 list-disc pl-4 text-muted-foreground">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>
      {link && (
        <Link href="/settings" className="shrink-0 font-medium text-accent hover:underline">
          設定を開く
        </Link>
      )}
    </div>
  );
}
