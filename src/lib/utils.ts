import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const yen = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : `${n < 0 ? "−" : ""}¥${Math.abs(Math.round(n)).toLocaleString("ja-JP")}`;
export const usd = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const pctFmt = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n.toFixed(1)}%`);
export const intFmt = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : n.toLocaleString("ja-JP");
