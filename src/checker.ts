// Fetches product pages and checks prices. Runs on the phone itself,
// both when you tap "Check now" and in the background.
import * as Notifications from "expo-notifications";
import { extractProduct, ProductInfo } from "./logic/price";
import { checkUrl } from "./logic/url";
import { applyError, applyPrice, formatMoney, Item, targetPrice } from "./logic/items";
import { loadItems, updateItem } from "./storage";

const TIMEOUT_MS = 20_000;
const MAX_HTML_CHARS = 4_000_000;
const DELAY_BETWEEN_STORES_MS = 1500; // be gentle with shop websites

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "en-AU,en;q=0.9",
};

export class CheckError extends Error {}

export async function fetchProduct(url: string): Promise<ProductInfo> {
  const check = checkUrl(url);
  if (!check.ok) throw new CheckError(check.reason);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(check.url, { headers: HEADERS, signal: controller.signal, credentials: "omit" });
  } catch {
    throw new CheckError("Couldn't reach the store. Check your internet connection.");
  } finally {
    clearTimeout(timer);
  }

  // A redirect must still land on a safe https page.
  if (res.url && !checkUrl(res.url).ok) throw new CheckError("The store redirected to an unsafe page, so it was skipped.");
  if (res.status === 403 || res.status === 429) throw new CheckError("The store blocked the automatic check. Try again later.");
  if (!res.ok) throw new CheckError(`The store returned an error (${res.status}).`);

  const html = (await res.text()).slice(0, MAX_HTML_CHARS);
  const product = extractProduct(html);
  if (!product) throw new CheckError("This page doesn't publish a readable price.");
  return product;
}

export async function notifyPriceHit(item: Item): Promise<void> {
  const target = targetPrice(item);
  await Notifications.scheduleNotificationAsync({
    content: {
      title: `On sale: ${item.name}`,
      body: `${item.store}: now ${formatMoney(item.currentPrice)} (your target ${formatMoney(target)})`,
      data: { itemId: item.id },
    },
    trigger: null,
  });
}

/** Checks one item, saves the result, alerts if needed. Returns the updated list. */
export async function checkItem(id: string): Promise<Item[]> {
  const items = await loadItems();
  const item = items.find((i) => i.id === id);
  if (!item) return items;
  const now = Date.now();
  try {
    const product = await fetchProduct(item.url);
    let alertItem: Item | null = null;
    const next = await updateItem(id, (current) => {
      const outcome = applyPrice(current, product.price, now, product.inStock);
      if (outcome.alert) alertItem = outcome.item;
      return outcome.item;
    });
    if (alertItem) await notifyPriceHit(alertItem).catch(() => {});
    return next;
  } catch (e) {
    const message = e instanceof CheckError ? e.message : "Something went wrong checking this item.";
    return updateItem(id, (current) => applyError(current, message, now));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function checkAll(): Promise<Item[]> {
  const items = await loadItems();
  let latest = items;
  for (let i = 0; i < items.length; i++) {
    if (i > 0) await sleep(DELAY_BETWEEN_STORES_MS);
    latest = await checkItem(items[i].id);
  }
  return latest;
}
