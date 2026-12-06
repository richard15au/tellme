// Reads the price from a product page's public HTML.
// It uses the standard product data shops publish for Google and other search
// engines (schema.org JSON-LD and product meta tags), so it works on most stores
// without any store-specific code or private APIs.

export type ProductInfo = {
  price: number;
  currency: string | null;
  name: string | null;
  image: string | null;
  inStock: boolean | null;
};

/** "$1,299.95" / "12.5" / 12.5 → number, or null */
export function parsePrice(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 && value < 1_000_000 ? round2(value) : null;
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[^\d.,]/g, "");
  if (!cleaned) return null;
  // Treat commas as thousands separators (AU format).
  const n = Number(cleaned.replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? round2(n) : null;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, "&");
}

function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v == null) return [];
  return Array.isArray(v) ? v : [v];
}

function typeIncludes(node: any, type: string): boolean {
  return asArray(node?.["@type"]).some((t) => typeof t === "string" && t.toLowerCase() === type.toLowerCase());
}

function firstString(v: any): string | null {
  for (const item of asArray(v)) {
    if (typeof item === "string" && item.trim()) return item.trim();
    if (item && typeof item === "object" && typeof item.url === "string") return item.url;
  }
  return null;
}

type OfferResult = { price: number; currency: string | null; inStock: boolean | null };

function readOffer(offer: any): OfferResult | null {
  if (!offer || typeof offer !== "object") return null;
  const price =
    parsePrice(offer.price) ??
    parsePrice(offer.lowPrice) ??
    parsePrice(asArray(offer.priceSpecification).map((p: any) => p?.price).find((p: any) => parsePrice(p) != null));
  if (price == null) return null;
  const availability = typeof offer.availability === "string" ? offer.availability.toLowerCase() : "";
  const inStock = availability ? /instock|limitedavailability|onlineonly/.test(availability) : null;
  const currency =
    (typeof offer.priceCurrency === "string" && offer.priceCurrency) ||
    (typeof offer.priceSpecification?.priceCurrency === "string" && offer.priceSpecification.priceCurrency) ||
    null;
  return { price, currency, inStock };
}

function cheapest(offers: OfferResult[]): OfferResult | null {
  const valid = offers.filter(Boolean);
  if (!valid.length) return null;
  return valid.reduce((a, b) => (b.price < a.price ? b : a));
}

function collectNodes(root: any, out: any[], depth = 0): void {
  if (depth > 8 || root == null) return;
  if (Array.isArray(root)) {
    for (const r of root) collectNodes(r, out, depth + 1);
    return;
  }
  if (typeof root !== "object") return;
  out.push(root);
  if (root["@graph"]) collectNodes(root["@graph"], out, depth + 1);
  if (root.mainEntity) collectNodes(root.mainEntity, out, depth + 1);
  if (root.hasVariant) collectNodes(root.hasVariant, out, depth + 1);
}

function fromJsonLd(html: string): Partial<ProductInfo> | null {
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const nodes: any[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const raw = m[1].trim();
    if (!raw) continue;
    for (const candidate of [raw, decodeEntities(raw)]) {
      try {
        collectNodes(JSON.parse(candidate), nodes);
        break;
      } catch {
        /* try the next form */
      }
    }
  }
  const products = nodes.filter((n) => typeIncludes(n, "Product") || typeIncludes(n, "ProductGroup"));
  for (const p of products) {
    const offerNodes = asArray(p.offers).flatMap((o: any) => (typeIncludes(o, "AggregateOffer") && o.offers ? asArray(o.offers).concat(o) : [o]));
    let best = cheapest(offerNodes.map(readOffer).filter((x): x is OfferResult => x != null));
    if (!best && p.hasVariant) {
      best = cheapest(asArray(p.hasVariant).flatMap((v: any) => asArray(v.offers).map(readOffer)).filter((x): x is OfferResult => x != null));
    }
    if (best) {
      return {
        price: best.price,
        currency: best.currency,
        inStock: best.inStock,
        name: typeof p.name === "string" ? decodeEntities(p.name.trim()) : null,
        image: firstString(p.image),
      };
    }
  }
  // Some pages publish a bare Offer node.
  const offer = cheapest(nodes.filter((n) => typeIncludes(n, "Offer") || typeIncludes(n, "AggregateOffer")).map(readOffer).filter((x): x is OfferResult => x != null));
  return offer ? { price: offer.price, currency: offer.currency, inStock: offer.inStock } : null;
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? "");
  return attrs;
}

function fromMetaTags(html: string): Partial<ProductInfo> {
  const metas: Record<string, string> = {};
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const a = parseAttributes(tag);
    const key = (a.property || a.name || a.itemprop || "").toLowerCase();
    if (key && a.content != null && metas[key] == null) metas[key] = a.content;
  }
  // itemprop="price" can also be on non-meta elements.
  let microPrice: string | null = null;
  const micro = html.match(/<[^>]+itemprop\s*=\s*["']price["'][^>]*>/i);
  if (micro) microPrice = parseAttributes(micro[0]).content ?? null;

  const price =
    parsePrice(metas["product:price:amount"]) ??
    parsePrice(metas["og:price:amount"]) ??
    parsePrice(metas["price"]) ??
    parsePrice(microPrice);
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return {
    price: price ?? undefined,
    currency: metas["product:price:currency"] || metas["og:price:currency"] || metas["pricecurrency"] || null,
    name: metas["og:title"] || metas["twitter:title"] || (titleTag ? decodeEntities(titleTag[1].trim()) : null),
    image: metas["og:image"] || null,
  };
}

/** Returns product info, or null when no price could be found on the page. */
export function extractProduct(html: string): ProductInfo | null {
  const ld = fromJsonLd(html);
  const meta = fromMetaTags(html);
  const price = ld?.price ?? meta.price;
  if (price == null) return null;
  return {
    price,
    currency: ld?.currency || meta.currency || null,
    name: (ld?.name || meta.name || null)?.slice(0, 200) ?? null,
    image: ld?.image || meta.image || null,
    inStock: ld?.inStock ?? null,
  };
}
