import { round2 } from "./price";

export type TargetType = "price" | "percent";

export type PricePoint = { t: number; p: number };

export type Item = {
  id: string;
  url: string;
  host: string;
  store: string;
  name: string;
  image: string | null;
  /** Price when you added the item: the base for a "% off" target. */
  basePrice: number;
  currentPrice: number | null;
  lowestPrice: number | null;
  targetType: TargetType;
  /** Dollar amount for "price", or percent (1-95) for "percent". */
  targetValue: number;
  history: PricePoint[];
  addedAt: number;
  lastChecked: number | null;
  lastError: string | null;
  /** Price we last alerted at; cleared when the price goes back above target. */
  alertedPrice: number | null;
  inStock: boolean | null;
};

export const MAX_HISTORY = 120;

export function targetPrice(item: Pick<Item, "targetType" | "targetValue" | "basePrice">): number {
  if (item.targetType === "percent") return round2(item.basePrice * (1 - item.targetValue / 100));
  return round2(item.targetValue);
}

export function validateTarget(type: TargetType, value: number, basePrice: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return "Enter a target above zero.";
  if (type === "percent" && (value < 1 || value > 95)) return "Percent off must be between 1 and 95.";
  if (type === "price" && basePrice > 0 && value >= basePrice) return "Target should be lower than the current price.";
  return null;
}

export type CheckOutcome = { item: Item; alert: boolean };

/** Applies a newly read price to an item and decides whether to send an alert. */
export function applyPrice(item: Item, price: number, now: number, inStock: boolean | null = null): CheckOutcome {
  const history = item.history.slice();
  const last = history[history.length - 1];
  if (!last || last.p !== price) history.push({ t: now, p: price });
  while (history.length > MAX_HISTORY) history.shift();

  const target = targetPrice(item);
  let alertedPrice = item.alertedPrice;
  let alert = false;
  if (price <= target) {
    // Alert the first time it hits target, and again if it drops even lower.
    if (alertedPrice == null || price < alertedPrice) {
      alert = true;
      alertedPrice = price;
    }
  } else {
    alertedPrice = null; // back above target: the next sale will alert again
  }

  return {
    alert,
    item: {
      ...item,
      currentPrice: price,
      lowestPrice: item.lowestPrice == null ? price : Math.min(item.lowestPrice, price),
      history,
      lastChecked: now,
      lastError: null,
      alertedPrice,
      inStock: inStock ?? item.inStock,
    },
  };
}

export function applyError(item: Item, message: string, now: number): Item {
  return { ...item, lastChecked: now, lastError: message.slice(0, 200) };
}

export function formatMoney(n: number | null | undefined): string {
  if (n == null) return "–";
  return "$" + n.toFixed(2);
}

export function percentOff(base: number, price: number | null): number | null {
  if (price == null || base <= 0) return null;
  return Math.round(((base - price) / base) * 100);
}
