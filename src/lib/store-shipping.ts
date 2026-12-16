import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";

const key = (platform: string, shop: string) => `${platform}|${shop}`;

/** 覚えたストア送料を「platform|shop → 円」で返す */
export function getStoreShippingMap(): Map<string, number> {
  const rows = db.select().from(schema.storeShipping).all();
  return new Map(rows.map((r) => [key(r.platform, r.shop), r.shippingJpy]));
}

export function lookupStoreShipping(map: Map<string, number>, platform: string, shop: string | null): number | null {
  if (!shop) return null;
  return map.get(key(platform, shop)) ?? null;
}

export function listStoreShipping() {
  return db.select().from(schema.storeShipping).all();
}

export function setStoreShipping(platform: string, shop: string, shippingJpy: number | null) {
  const where = and(eq(schema.storeShipping.platform, platform), eq(schema.storeShipping.shop, shop));
  if (shippingJpy === null) {
    db.delete(schema.storeShipping).where(where).run();
    return;
  }
  const now = new Date().toISOString();
  db.insert(schema.storeShipping)
    .values({ platform, shop, shippingJpy, updatedAt: now })
    .onConflictDoUpdate({
      target: [schema.storeShipping.platform, schema.storeShipping.shop],
      set: { shippingJpy, updatedAt: now },
    })
    .run();
}
