import { describe, expect, it, vi } from "vitest";
import {
  consentUrl,
  descriptionToHtml,
  createShippingFulfillment,
  ensureLocation,
  getOrderDetail,
  exchangeAuthCode,
  extractAuthCode,
  getCategoryAspects,
  publishOffer,
  saveDraft,
  type DraftInput,
} from "./ebay-sell";
import { parseEbaySearch } from "./ebay";

const res = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const asFetch = (f: ReturnType<typeof vi.fn>) => f as unknown as typeof fetch;

describe("連携", () => {
  it("同意画面の URL に RuName と権限が入る", () => {
    const u = new URL(consentUrl("APP", "My_RuName"));
    expect(u.origin).toBe("https://auth.ebay.com");
    expect(u.searchParams.get("redirect_uri")).toBe("My_RuName");
    expect(u.searchParams.get("scope")).toContain("sell.inventory");
    expect(u.searchParams.get("response_type")).toBe("code");
  });
  it("貼られた URL から code を取り出す", () => {
    expect(extractAuthCode("https://www.ebay.com/?state=x&code=v%5E1.1%23abc&expires_in=299")).toBe("v^1.1#abc");
    expect(extractAuthCode("v%5E1.1%23abc")).toBe("v^1.1#abc");
    expect(extractAuthCode("https://www.ebay.com/?isAuthSuccessful=false")).toBeNull();
    expect(extractAuthCode("")).toBeNull();
  });
  it("code をリフレッシュトークンに交換する", async () => {
    const f = vi.fn().mockResolvedValue(res(200, { access_token: "A", expires_in: 7200, refresh_token: "R", refresh_token_expires_in: 100 }));
    const r = await exchangeAuthCode({ appId: "a", certId: "c", ruName: "RU", code: "CODE" }, asFetch(f));
    expect(r.refreshToken).toBe("R");
    const body = new URLSearchParams(String(f.mock.calls[0][1].body));
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("redirect_uri")).toBe("RU");
  });
});

const draft: DraftInput = {
  sku: "JP-1",
  title: "Sony WH-1000XM5",
  descriptionHtml: "<p>New</p>",
  aspects: { Brand: ["Sony"] },
  imageUrls: ["https://x/a.jpg"],
  condition: "NEW",
  ean: "4548736132580",
  quantity: 1,
  priceUsd: 299.5,
  categoryId: "112529",
  policies: { fulfillmentPolicyId: "F", paymentPolicyId: "P", returnPolicyId: "R" },
  merchantLocationKey: "jp-1234567",
};

describe("下書き保存と公開", () => {
  it("商品を保存し、オファーを新しく作る（公開はしない）", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(res(204))
      .mockResolvedValueOnce(res(404, { errors: [{ errorId: 25713, message: "not found" }] }))
      .mockResolvedValueOnce(res(201, { offerId: "O1" }));
    const r = await saveDraft("T", draft, null, asFetch(f));
    expect(r.offerId).toBe("O1");
    const [u1, i1] = f.mock.calls[0];
    expect(u1).toBe("https://api.ebay.com/sell/inventory/v1/inventory_item/JP-1");
    expect(i1.method).toBe("PUT");
    expect(i1.headers["Content-Language"]).toBe("en-US");
    expect(JSON.parse(i1.body).product.ean).toEqual(["4548736132580"]);
    const offer = JSON.parse(f.mock.calls[2][1].body);
    expect(offer.pricingSummary.price).toEqual({ value: "299.50", currency: "USD" });
    expect(offer.listingPolicies.fulfillmentPolicyId).toBe("F");
    expect(f.mock.calls.some(([u]) => String(u).includes("/publish"))).toBe(false);
  });
  it("オファーがあれば上書きする", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(204)).mockResolvedValueOnce(res(204));
    const r = await saveDraft("T", draft, "O9", asFetch(f));
    expect(r.offerId).toBe("O9");
    expect(f.mock.calls[1][0]).toBe("https://api.ebay.com/sell/inventory/v1/offer/O9");
    expect(f.mock.calls[1][1].method).toBe("PUT");
  });
  it("eBay のエラーメッセージを返す", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(400, { errors: [{ errorId: 25002, message: "Invalid category" }] }));
    await expect(saveDraft("T", draft, null, asFetch(f))).rejects.toThrow("Invalid category");
  });
  it("公開して出品番号を返す", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(200, { listingId: "1234567890" }));
    expect(await publishOffer("T", "O1", asFetch(f))).toEqual({ listingId: "1234567890" });
    expect(f.mock.calls[0][0]).toBe("https://api.ebay.com/sell/inventory/v1/offer/O1/publish");
  });
});

describe("発送元・カテゴリ", () => {
  it("発送元が無ければ作る", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(404, { errors: [{ errorId: 25804 }] })).mockResolvedValueOnce(res(204));
    expect(await ensureLocation("T", "jp-1", { postalCode: "123-4567", stateOrProvince: "Tokyo", city: "Setagaya-ku" }, asFetch(f))).toBe(
      "created",
    );
    const body = JSON.parse(f.mock.calls[1][1].body);
    expect(body.location.address.country).toBe("JP");
    expect(body.locationTypes).toEqual(["WAREHOUSE"]);
  });
  it("必須・おすすめの商品情報だけ返す", async () => {
    const f = vi.fn().mockResolvedValueOnce(
      res(200, {
        aspects: [
          { localizedAspectName: "Brand", aspectConstraint: { aspectRequired: true }, aspectValues: [{ localizedValue: "Sony" }] },
          { localizedAspectName: "Color", aspectConstraint: { aspectUsage: "RECOMMENDED" } },
          { localizedAspectName: "Rare", aspectConstraint: { aspectUsage: "OPTIONAL" } },
        ],
      }),
    );
    const a = await getCategoryAspects("T", "112529", asFetch(f));
    expect(a.map((x) => x.name)).toEqual(["Brand", "Color"]);
    expect(a[0]).toMatchObject({ required: true, values: ["Sony"] });
  });
  it("検索結果からカテゴリを読む", () => {
    const r = parseEbaySearch({ itemSummaries: [{ itemId: "1", title: "t", price: { value: "1", currency: "USD" }, leafCategoryIds: ["183454"] }] });
    expect(r.listings[0].categoryId).toBe("183454");
  });
});

describe("descriptionToHtml", () => {
  it("HTML を無害化し、箇条書きにする", () => {
    expect(descriptionToHtml("Brand new <script>\n\n- Item A\n- Item B")).toBe("<p>Brand new &lt;script&gt;</p>\n<ul><li>Item A</li><li>Item B</li></ul>");
  });
});

describe("発送", () => {
  it("注文から宛名を読む", async () => {
    const f = vi.fn().mockResolvedValueOnce(
      res(200, {
        orderId: "O1",
        pricingSummary: { total: { value: "150.00" } },
        lineItems: [{ lineItemId: "L1", title: "Box", quantity: 1, sku: "JP-1", total: { value: "150.00" } }],
        fulfillmentStartInstructions: [
          { shippingStep: { shipTo: { fullName: "John Smith", contactAddress: { addressLine1: "1 Main St", city: "Austin", stateOrProvince: "TX", postalCode: "78701", countryCode: "US" }, primaryPhone: { phoneNumber: "5125550100" } } } },
        ],
      }),
    );
    const d = await getOrderDetail("T", "O1", asFetch(f));
    expect(d.shipTo).toMatchObject({ fullName: "John Smith", countryCode: "US", phone: "5125550100", addressLine2: null });
    expect(d.lineItems[0].lineItemId).toBe("L1");
  });
  it("追跡番号を登録する", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response(null, { status: 201, headers: { location: "https://api.ebay.com/sell/fulfillment/v1/order/O1/shipping_fulfillment/F9" } }));
    const r = await createShippingFulfillment(
      "T",
      { orderId: "O1", lineItems: [{ lineItemId: "L1", quantity: 1 }], carrier: "JapanPost", trackingNumber: "EM123JP", shippedAt: "2026-12-16T00:00:00.000Z" },
      asFetch(f),
    );
    expect(r.fulfillmentId).toBe("F9");
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body).toMatchObject({ shippingCarrierCode: "JapanPost", trackingNumber: "EM123JP", lineItems: [{ lineItemId: "L1", quantity: 1 }] });
  });
});
