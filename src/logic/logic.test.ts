import { extractProduct, parsePrice } from "./price";
import { checkUrl, extractUrl, storeName } from "./url";
import { applyPrice, Item, targetPrice, validateTarget } from "./items";

describe("parsePrice", () => {
  it("handles AU formats", () => {
    expect(parsePrice("$1,299.95")).toBe(1299.95);
    expect(parsePrice("12.5")).toBe(12.5);
    expect(parsePrice(19)).toBe(19);
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("free")).toBeNull();
    expect(parsePrice(-3)).toBeNull();
  });
});

describe("extractProduct", () => {
  it("reads JSON-LD Product offers", () => {
    const html = `<html><head><script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Product","name":"Swisse Ultiboost Magnesium 120 Tablets",
       "image":["https://img.example/a.jpg"],
       "offers":{"@type":"Offer","price":"24.99","priceCurrency":"AUD","availability":"https://schema.org/InStock"}}
    </script></head></html>`;
    expect(extractProduct(html)).toEqual({
      price: 24.99,
      currency: "AUD",
      name: "Swisse Ultiboost Magnesium 120 Tablets",
      image: "https://img.example/a.jpg",
      inStock: true,
    });
  });

  it("reads @graph, arrays and AggregateOffer lowPrice", () => {
    const html = `<script type='application/ld+json'>[{"@type":"BreadcrumbList"},
      {"@graph":[{"@type":["Product"],"name":"Air Fryer","offers":{"@type":"AggregateOffer","lowPrice":49,"highPrice":79,"priceCurrency":"AUD"}}]}]</script>`;
    const p = extractProduct(html)!;
    expect(p.price).toBe(49);
    expect(p.name).toBe("Air Fryer");
  });

  it("picks the cheapest of several offers", () => {
    const html = `<script type="application/ld+json">{"@type":"Product","name":"X","offers":[{"price":"30"},{"price":"25.5"}]}</script>`;
    expect(extractProduct(html)!.price).toBe(25.5);
  });

  it("falls back to product meta tags in any attribute order", () => {
    const html = `<meta content="15.00" property="product:price:amount"><meta property="og:title" content="Kids Towel &amp; Hood"><title>ignored</title>`;
    const p = extractProduct(html)!;
    expect(p.price).toBe(15);
    expect(p.name).toBe("Kids Towel & Hood");
  });

  it("reads microdata itemprop price", () => {
    expect(extractProduct(`<span itemprop="price" content="8.40">$8.40</span>`)!.price).toBe(8.4);
  });

  it("returns null when no price is published", () => {
    expect(extractProduct("<html><title>Shop</title><div>$10</div></html>")).toBeNull();
  });

  it("survives broken JSON-LD", () => {
    expect(extractProduct(`<script type="application/ld+json">{oops</script><meta property="og:price:amount" content="5">`)!.price).toBe(5);
  });
});

describe("checkUrl", () => {
  it("accepts public https shop links and strips the fragment", () => {
    const r = checkUrl("https://www.kmart.com.au/product/towel-43291/#reviews");
    expect(r).toEqual({ ok: true, url: "https://www.kmart.com.au/product/towel-43291/", host: "www.kmart.com.au" });
  });
  it("rejects unsafe links", () => {
    for (const bad of ["http://www.kmart.com.au/x", "javascript:alert(1)", "https://192.168.1.1/", "https://localhost/x", "https://user:pw@shop.com.au/", "https://[::1]/", "https://router/", "file:///etc/passwd", ""]) {
      expect(checkUrl(bad).ok).toBe(false);
    }
  });
  it("extracts links from shared text", () => {
    expect(extractUrl("Look at this! https://www.coles.com.au/product/abc-123.")).toBe("https://www.coles.com.au/product/abc-123");
    expect(extractUrl("no link")).toBeNull();
  });
  it("names stores", () => {
    expect(storeName("www.chemistwarehouse.com.au")).toBe("Chemist Warehouse");
    expect(storeName("m.woolworths.com.au")).toBe("Woolworths");
    expect(storeName("shop.example.com.au")).toBe("shop.example.com.au");
  });
});

describe("targets and alerts", () => {
  const base: Item = {
    id: "1", url: "https://www.kmart.com.au/p", host: "www.kmart.com.au", store: "Kmart", name: "Lamp", image: null,
    basePrice: 40, currentPrice: 40, lowestPrice: 40, targetType: "percent", targetValue: 25,
    history: [{ t: 0, p: 40 }], addedAt: 0, lastChecked: 0, lastError: null, alertedPrice: null, inStock: null,
  };

  it("computes targets", () => {
    expect(targetPrice(base)).toBe(30);
    expect(targetPrice({ ...base, targetType: "price", targetValue: 32.5 })).toBe(32.5);
  });

  it("validates targets", () => {
    expect(validateTarget("percent", 0, 40)).not.toBeNull();
    expect(validateTarget("percent", 99, 40)).not.toBeNull();
    expect(validateTarget("price", 45, 40)).not.toBeNull();
    expect(validateTarget("price", 30, 40)).toBeNull();
  });

  it("alerts once at target, again only on a further drop, and re-arms after price recovers", () => {
    let r = applyPrice(base, 35, 1);
    expect(r.alert).toBe(false);
    r = applyPrice(r.item, 30, 2);
    expect(r.alert).toBe(true);
    r = applyPrice(r.item, 30, 3);
    expect(r.alert).toBe(false);
    r = applyPrice(r.item, 28, 4);
    expect(r.alert).toBe(true);
    r = applyPrice(r.item, 40, 5);
    expect(r.alert).toBe(false);
    expect(r.item.alertedPrice).toBeNull();
    r = applyPrice(r.item, 29, 6);
    expect(r.alert).toBe(true);
    expect(r.item.lowestPrice).toBe(28);
    expect(r.item.history.map((h) => h.p)).toEqual([40, 35, 30, 28, 40, 29]);
  });
});
