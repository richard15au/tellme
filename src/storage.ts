// Everything is stored only on this phone. Nothing is uploaded anywhere.
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Item } from "./logic/items";

const ITEMS_KEY = "tellme.items.v1";
const SETTINGS_KEY = "tellme.settings.v1";

export type Settings = {
  /** Hours between automatic checks. */
  intervalHours: 6 | 12 | 24;
  /** Require fingerprint / face / PIN to open the app. */
  lockEnabled: boolean;
};

export const DEFAULT_SETTINGS: Settings = { intervalHours: 12, lockEnabled: false };

export async function loadItems(): Promise<Item[]> {
  try {
    const raw = await AsyncStorage.getItem(ITEMS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveItems(items: Item[]): Promise<void> {
  await AsyncStorage.setItem(ITEMS_KEY, JSON.stringify(items));
}

/** Read-modify-write so a background check and the screen don't overwrite each other's changes. */
export async function updateItem(id: string, change: (item: Item) => Item): Promise<Item[]> {
  const items = await loadItems();
  const next = items.map((i) => (i.id === id ? change(i) : i));
  await saveItems(next);
  return next;
}

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    const s = raw ? JSON.parse(raw) : {};
    return {
      intervalHours: [6, 12, 24].includes(s.intervalHours) ? s.intervalHours : DEFAULT_SETTINGS.intervalHours,
      lockEnabled: s.lockEnabled === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}
