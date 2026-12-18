import { Suspense } from "react";
import os from "node:os";
import { connection } from "next/server";
import QRCode from "qrcode";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";

/** この PC の Wi-Fi／有線 LAN の IP アドレス（家のネットワーク内のもの）を、それらしい順に並べる */
function lanAddresses() {
  const found: { name: string; address: string }[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      if (!/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) continue;
      found.push({ name, address: a.address });
    }
  }
  const score = (n: string) => (/wi-?fi|wlan|無線/i.test(n) ? 0 : /vethernet|virtual|vmware|vbox|docker|wsl/i.test(n) ? 2 : 1);
  return found.sort((x, y) => score(x.name) - score(y.name) || (x.address.startsWith("192.168.") ? -1 : 1));
}

async function PhoneAccess() {
  await connection();
  const passcode = process.env.APP_PASSCODE;
  if (!passcode) {
    return (
      <Card className="max-w-xl space-y-3 p-6 text-sm">
        <p className="font-medium">今は「この PC だけで開く」モードで起動しています。</p>
        <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>今の黒いウィンドウを閉じます。</li>
          <li>
            フォルダの中の <b className="text-foreground">start-phone.bat</b> をダブルクリックします。
          </li>
          <li>この画面が自動で開き、スマホ用の QR コードが表示されます。</li>
        </ol>
        <p className="text-xs text-muted-foreground">スマホとこの PC が同じ Wi-Fi につながっている必要があります。</p>
      </Card>
    );
  }

  const port = process.env.PORT ?? "3000";
  const addresses = lanAddresses();
  if (addresses.length === 0) {
    return (
      <Card className="max-w-xl p-6 text-sm">
        この PC の Wi-Fi（LAN）のアドレスが見つかりませんでした。PC が Wi-Fi か有線 LAN につながっているか確認してください。
      </Card>
    );
  }
  const items = await Promise.all(
    addresses.map(async (a) => {
      const url = `http://${a.address}:${port}/`;
      const svg = await QRCode.toString(`${url}?pass=${passcode}`, { type: "svg", margin: 1, width: 200 });
      return { ...a, url, svg };
    }),
  );
  const [main, ...others] = items;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card className="flex flex-col gap-6 p-6 sm:flex-row">
        <div
          className="size-[200px] shrink-0 self-center overflow-hidden rounded-lg bg-white p-1"
          dangerouslySetInnerHTML={{ __html: main.svg }}
        />
        <div className="space-y-3 text-sm">
          <p className="font-medium">スマホのカメラでこの QR コードを読み取ってください。</p>
          <p className="text-muted-foreground">うまくいかないときは、スマホのブラウザ（Safari・Chrome）に次のアドレスを入れて、合言葉を入力します。</p>
          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">アドレス</div>
            <div className="font-mono text-base">{main.url}</div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">合言葉</div>
            <div className="font-mono text-2xl tracking-widest">{passcode}</div>
          </div>
        </div>
      </Card>

      <Card className="space-y-2 p-6 text-sm">
        <p className="font-medium">つながらないとき</p>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>スマホとこの PC が<b className="text-foreground">同じ Wi-Fi</b> につながっているか確認してください（スマホの Wi-Fi がオフでモバイル回線になっていると開けません）。</li>
          <li>
            初回に「Windows セキュリティの重要な警告」が出たら、<b className="text-foreground">プライベート ネットワーク</b>にチェックを入れて「アクセスを許可する」を押してください。閉じてしまった場合は、黒いウィンドウを閉じて start-phone.bat を起動し直すと、もう一度出ることがあります。
          </li>
          <li>ホテルやカフェなどの Wi-Fi は、機器どうしの通信が禁止されていて使えないことがあります。</li>
          <li>アプリは PC で動いているので、PC の黒いウィンドウを閉じたり、PC がスリープしたりするとスマホからも開けなくなります。</li>
        </ul>
        {others.length > 0 && (
          <div className="pt-2">
            <p className="text-muted-foreground">上のアドレスで開けないときは、こちらも試してください：</p>
            <ul className="mt-1 space-y-0.5 font-mono text-xs">
              {others.map((o) => (
                <li key={o.address}>
                  {o.url} <span className="text-muted-foreground">（{o.name}）</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function PhonePage() {
  return (
    <>
      <PageHeader title="スマホで開く" description="同じ Wi-Fi のスマホから、このアプリを使えます" />
      <div className="p-4 sm:p-6">
        <Suspense fallback={<div className="text-sm text-muted-foreground">読み込み中…</div>}>
          <PhoneAccess />
        </Suspense>
      </div>
    </>
  );
}
