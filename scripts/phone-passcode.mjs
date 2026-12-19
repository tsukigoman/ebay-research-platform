// start-phone.bat から呼ばれる。スマホ用の合言葉（8文字）を data/phone-passcode.txt に用意して標準出力に出し、
// 案内文は標準エラーに出す（.bat に日本語を書くと Windows の cmd が文字化け・誤動作することがあるため、ここで表示する）
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const file = "data/phone-passcode.txt";
let pass = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
if (!/^[A-Z0-9]{8}$/.test(pass)) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  pass = [...randomBytes(8)].map((b) => chars[b % 32]).join("");
  mkdirSync("data", { recursive: true });
  writeFileSync(file, pass);
}
console.error(`eBay リサーチを「スマホでも開ける」モードで起動しています...
このウィンドウは閉じないでください（閉じるとアプリも止まります）

  スマホ用の合言葉: ${pass}
  PC のブラウザに出る QR コードを、スマホのカメラで読み取ってください。
  「Windows セキュリティの重要な警告」が出たら、
  「プライベート ネットワーク」にチェックを入れて「アクセスを許可する」を押してください。
`);
process.stdout.write(pass);
