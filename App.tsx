import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, AppState, FlatList, Image, KeyboardAvoidingView, Linking, Modal, Pressable,
  RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import * as LocalAuthentication from "expo-local-authentication";
import * as Notifications from "expo-notifications";
import { useShareIntent } from "expo-share-intent";

import { checkAll, checkItem, fetchProduct, CheckError } from "./src/checker";
import { scheduleBackgroundChecks, setupNotifications } from "./src/background";
import { DEFAULT_SETTINGS, loadItems, loadSettings, saveItems, saveSettings, Settings } from "./src/storage";
import { checkUrl, extractUrl, storeName } from "./src/logic/url";
import { parsePrice, ProductInfo } from "./src/logic/price";
import { formatMoney, Item, percentOff, TargetType, targetPrice, validateTarget } from "./src/logic/items";
import { ErrorBoundary, reportError } from "./src/crash";

const C = { bg: "#F6F7F9", card: "#FFFFFF", text: "#14161A", muted: "#6B7280", line: "#E5E7EB", accent: "#0E7C66", accentSoft: "#E3F3EF", warn: "#B45309", warnSoft: "#FEF3C7", danger: "#B91C1C" };
const LOCK_AFTER_MS = 30_000;

export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <Root />
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

function Root() {
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [locked, setLocked] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [addUrl, setAddUrl] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const backgroundedAt = useRef<number | null>(null);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({ resetOnBackground: true });

  // Load data, then lock if needed.
  useEffect(() => {
    (async () => {
      let loaded = DEFAULT_SETTINGS;
      try {
        const [i, s] = await Promise.all([loadItems(), loadSettings()]);
        loaded = s;
        setItems(i);
        setSettings(s);
        setLocked(s.lockEnabled);
      } catch (e) {
        reportError(e, "Loading your list");
      }
      setReady(true);
      await setupNotifications().catch(() => false);
      await scheduleBackgroundChecks(loaded.intervalHours).catch(() => false);
    })();
  }, []);

  const unlock = useCallback(async () => {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock TellMe" });
    if (r.success) setLocked(false);
  }, []);

  useEffect(() => {
    if (locked && ready) unlock();
  }, [locked, ready, unlock]);

  // Re-lock after the app has been in the background, and refresh the list on return.
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (state) => {
      if (state === "background") backgroundedAt.current = Date.now();
      if (state === "active") {
        setItems(await loadItems());
        if (settings.lockEnabled && backgroundedAt.current && Date.now() - backgroundedAt.current > LOCK_AFTER_MS) setLocked(true);
        backgroundedAt.current = null;
      }
    });
    return () => sub.remove();
  }, [settings.lockEnabled]);

  // Something shared into the app from a store app or browser.
  useEffect(() => {
    if (!hasShareIntent) return;
    const url = shareIntent.webUrl || extractUrl(shareIntent.text);
    if (url) setAddUrl(url);
    else Alert.alert("No link found", "Share a product page link from the store's app or website.");
    resetShareIntent();
  }, [hasShareIntent, shareIntent, resetShareIntent]);

  // Tapping a sale notification opens that item.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const id = r.notification.request.content.data?.itemId;
      if (typeof id === "string") setDetailId(id);
    });
    return () => sub.remove();
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    setItems(await checkAll());
    setRefreshing(false);
  };

  const openAdd = async () => {
    let fromClipboard = "";
    try {
      const clip = await Clipboard.getStringAsync();
      const url = extractUrl(clip);
      const c = url ? checkUrl(url) : null;
      if (url && c?.ok && !items.some((i) => i.url === c.url)) fromClipboard = url;
    } catch {}
    setAddUrl(fromClipboard);
  };

  if (!ready) return <View style={[s.fill, s.center]}><ActivityIndicator color={C.accent} /></View>;

  if (locked) {
    return (
      <SafeAreaView style={[s.fill, s.center, { backgroundColor: C.bg }]}>
        <Text style={s.lockTitle}>TellMe is locked</Text>
        <Pressable style={s.primaryBtn} onPress={unlock}><Text style={s.primaryBtnText}>Unlock</Text></Pressable>
      </SafeAreaView>
    );
  }

  const hits = items.filter((i) => i.currentPrice != null && i.currentPrice <= targetPrice(i)).length;

  return (
    <SafeAreaView style={[s.fill, { backgroundColor: C.bg }]} edges={["top", "left", "right"]}>
      <StatusBar style="dark" />
      <View style={s.header}>
        <View style={s.fill}>
          <Text style={s.title}>TellMe</Text>
          <Text style={s.subtitle}>
            {items.length === 0 ? "Nothing watched yet" : `${items.length} watched${hits ? ` · ${hits} at target` : ""}`}
          </Text>
        </View>
        <Pressable onPress={() => setShowSettings(true)} style={s.ghostBtn} accessibilityLabel="Settings"><Text style={s.ghostBtnText}>Settings</Text></Pressable>
      </View>

      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 120, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[C.accent]} />}
        ListEmptyComponent={<EmptyState />}
        renderItem={({ item }) => <ItemCard item={item} onPress={() => setDetailId(item.id)} />}
      />

      <Pressable style={s.fab} onPress={openAdd}><Text style={s.fabText}>+ Add item</Text></Pressable>

      {addUrl !== null && (
        <AddSheet
          initialUrl={addUrl}
          existing={items}
          onClose={() => setAddUrl(null)}
          onSave={async (item) => {
            const next = [item, ...(await loadItems())];
            await saveItems(next);
            setItems(next);
            setAddUrl(null);
          }}
        />
      )}

      {detailId && items.find((i) => i.id === detailId) && (
        <DetailSheet
          item={items.find((i) => i.id === detailId)!}
          onClose={() => setDetailId(null)}
          onChange={setItems}
        />
      )}

      {showSettings && (
        <SettingsSheet
          settings={settings}
          onClose={() => setShowSettings(false)}
          onChange={async (next) => {
            setSettings(next);
            await saveSettings(next);
          }}
        />
      )}
    </SafeAreaView>
  );
}

function EmptyState() {
  return (
    <View style={s.empty}>
      <Text style={s.emptyTitle}>Watch a price</Text>
      <Text style={s.emptyText}>1. Open a product in any store's app or website.</Text>
      <Text style={s.emptyText}>2. Tap Share and choose TellMe (or copy the link and tap + Add item).</Text>
      <Text style={s.emptyText}>3. Set a target price or % off. You'll get a notification when it's reached.</Text>
    </View>
  );
}

function StatusPill({ item }: { item: Item }) {
  const target = targetPrice(item);
  if (item.lastError) return <Text style={[s.pill, { backgroundColor: C.warnSoft, color: C.warn }]}>Check failed</Text>;
  if (item.currentPrice != null && item.currentPrice <= target) return <Text style={[s.pill, { backgroundColor: C.accentSoft, color: C.accent }]}>At target</Text>;
  return <Text style={[s.pill, { backgroundColor: C.bg, color: C.muted }]}>Watching</Text>;
}

function ItemCard({ item, onPress }: { item: Item; onPress: () => void }) {
  const off = percentOff(item.basePrice, item.currentPrice);
  return (
    <Pressable style={s.card} onPress={onPress}>
      {item.image ? <Image source={{ uri: item.image }} style={s.thumb} /> : <View style={[s.thumb, s.center]}><Text style={s.thumbText}>{item.store.slice(0, 2)}</Text></View>}
      <View style={s.fill}>
        <Text style={s.store}>{item.store}</Text>
        <Text style={s.itemName} numberOfLines={2}>{item.name}</Text>
        <View style={s.row}>
          <Text style={s.price}>{formatMoney(item.currentPrice)}</Text>
          {off != null && off > 0 && <Text style={s.off}>{off}% off</Text>}
          <View style={s.fill} />
          <StatusPill item={item} />
        </View>
        <Text style={s.meta}>Target {formatMoney(targetPrice(item))}{item.targetType === "percent" ? ` (${item.targetValue}% off)` : ""}</Text>
      </View>
    </Pressable>
  );
}

function TargetEditor({ basePrice, type, value, onType, onValue }: { basePrice: number; type: TargetType; value: string; onType: (t: TargetType) => void; onValue: (v: string) => void }) {
  const n = Number(value);
  const preview = basePrice > 0 && n > 0 ? targetPrice({ targetType: type, targetValue: n, basePrice }) : null;
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>Notify me when it's</Text>
      <View style={s.segment}>
        {(["percent", "price"] as TargetType[]).map((t) => (
          <Pressable key={t} style={[s.segmentBtn, type === t && s.segmentOn]} onPress={() => onType(t)}>
            <Text style={[s.segmentText, type === t && s.segmentTextOn]}>{t === "percent" ? "% off" : "At or below $"}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={s.input}
        keyboardType="decimal-pad"
        value={value}
        onChangeText={(v) => onValue(v.replace(/[^\d.]/g, ""))}
        placeholder={type === "percent" ? "e.g. 25" : "e.g. 19.99"}
        maxLength={9}
      />
      {preview != null && <Text style={s.meta}>You'll be notified at {formatMoney(preview)} or less.</Text>}
    </View>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="height" style={s.sheetBackdrop}>
        <View style={s.sheet}>
          <View style={s.sheetHeader}>
            <Text style={s.sheetTitle}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12}><Text style={s.ghostBtnText}>Close</Text></Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function AddSheet({ initialUrl, existing, onClose, onSave }: { initialUrl: string; existing: Item[]; onClose: () => void; onSave: (item: Item) => void }) {
  const [url, setUrl] = useState(initialUrl);
  const [reading, setReading] = useState(false);
  const [product, setProduct] = useState<ProductInfo | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [manualPrice, setManualPrice] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<TargetType>("percent");
  const [value, setValue] = useState("20");
  const [error, setError] = useState<string | null>(null);

  const read = useCallback(async (raw: string) => {
    const check = checkUrl(raw);
    setProduct(null);
    setReadError(null);
    setError(null);
    if (!check.ok) return setError(check.reason);
    if (existing.some((i) => i.url === check.url)) return setError("You're already watching this item.");
    setReading(true);
    try {
      const p = await fetchProduct(check.url);
      setProduct(p);
      setName(p.name || "");
    } catch (e) {
      setReadError(e instanceof CheckError ? e.message : "Couldn't read this page.");
    } finally {
      setReading(false);
    }
  }, [existing]);

  useEffect(() => {
    if (initialUrl) read(initialUrl);
  }, [initialUrl, read]);

  const basePrice = product?.price ?? parsePrice(manualPrice) ?? 0;

  const save = () => {
    const check = checkUrl(url);
    if (!check.ok) return setError(check.reason);
    if (!basePrice) return setError("Enter the current price so the target can be worked out.");
    const tv = Number(value);
    const problem = validateTarget(type, tv, basePrice);
    if (problem) return setError(problem);
    const now = Date.now();
    onSave({
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      url: check.url,
      host: check.host,
      store: storeName(check.host),
      name: (name.trim() || product?.name || storeName(check.host) + " item").slice(0, 200),
      image: product?.image && checkUrl(product.image).ok ? product.image : null,
      basePrice,
      currentPrice: product ? product.price : basePrice,
      lowestPrice: product ? product.price : basePrice,
      targetType: type,
      targetValue: tv,
      history: [{ t: now, p: basePrice }],
      addedAt: now,
      lastChecked: product ? now : null,
      lastError: product ? null : readError,
      alertedPrice: null,
      inStock: product?.inStock ?? null,
    });
  };

  return (
    <Sheet title="Add item" onClose={onClose}>
      <Text style={s.label}>Product link</Text>
      <View style={s.row}>
        <TextInput style={[s.input, s.fill]} value={url} onChangeText={setUrl} placeholder="https://www.kmart.com.au/product/..." autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Pressable style={s.smallBtn} onPress={() => read(url)}><Text style={s.smallBtnText}>Read</Text></Pressable>
      </View>

      {reading && <View style={s.row}><ActivityIndicator color={C.accent} /><Text style={s.meta}>  Reading price…</Text></View>}

      {product && (
        <View style={s.found}>
          <Text style={s.store}>{(() => { const c = checkUrl(url); return c.ok ? storeName(c.host) : ""; })()}</Text>
          <Text style={s.price}>{formatMoney(product.price)}</Text>
          {product.inStock === false && <Text style={[s.meta, { color: C.warn }]}>Currently out of stock</Text>}
        </View>
      )}

      {readError && (
        <View style={[s.found, { backgroundColor: C.warnSoft }]}>
          <Text style={{ color: C.warn }}>{readError}</Text>
          <Text style={s.meta}>You can still add it with the price you see. Automatic checks may not work for this store.</Text>
          <TextInput style={s.input} keyboardType="decimal-pad" value={manualPrice} onChangeText={setManualPrice} placeholder="Current price, e.g. 29.99" />
        </View>
      )}

      {(product || readError) && (
        <>
          <Text style={s.label}>Name</Text>
          <TextInput style={s.input} value={name} onChangeText={setName} placeholder="What is it?" maxLength={200} />
          <TargetEditor basePrice={basePrice} type={type} value={value} onType={setType} onValue={setValue} />
        </>
      )}

      {error && <Text style={{ color: C.danger }}>{error}</Text>}

      {(product || readError) && <Pressable style={s.primaryBtn} onPress={save}><Text style={s.primaryBtnText}>Start watching</Text></Pressable>}
    </Sheet>
  );
}

function DetailSheet({ item, onClose, onChange }: { item: Item; onClose: () => void; onChange: (items: Item[]) => void }) {
  const [checking, setChecking] = useState(false);
  const [type, setType] = useState<TargetType>(item.targetType);
  const [value, setValue] = useState(String(item.targetValue));
  const [error, setError] = useState<string | null>(null);

  const saveTarget = async () => {
    const tv = Number(value);
    const problem = validateTarget(type, tv, item.basePrice);
    if (problem) return setError(problem);
    const next = (await loadItems()).map((i) => (i.id === item.id ? { ...i, targetType: type, targetValue: tv, alertedPrice: null } : i));
    await saveItems(next);
    onChange(next);
    setError(null);
  };

  const remove = () =>
    Alert.alert("Stop watching?", item.name, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        const next = (await loadItems()).filter((i) => i.id !== item.id);
        await saveItems(next);
        onChange(next);
        onClose();
      } },
    ]);

  const history = item.history.slice().reverse();

  return (
    <Sheet title={item.store} onClose={onClose}>
      <Text style={s.itemName}>{item.name}</Text>
      <View style={s.statsRow}>
        <Stat label="Now" value={formatMoney(item.currentPrice)} />
        <Stat label="Target" value={formatMoney(targetPrice(item))} />
        <Stat label="Lowest seen" value={formatMoney(item.lowestPrice)} />
      </View>
      <Text style={s.meta}>
        {item.lastChecked ? `Last checked ${new Date(item.lastChecked).toLocaleString("en-AU")}` : "Not checked yet"}
        {item.inStock === false ? " · out of stock" : ""}
      </Text>
      {item.lastError && <Text style={{ color: C.warn }}>{item.lastError}</Text>}

      <View style={s.row}>
        <Pressable style={[s.smallBtn, s.fill]} onPress={() => Linking.openURL(item.url)}><Text style={s.smallBtnText}>Open in store</Text></Pressable>
        <View style={{ width: 8 }} />
        <Pressable style={[s.smallBtn, s.fill]} disabled={checking} onPress={async () => { setChecking(true); onChange(await checkItem(item.id)); setChecking(false); }}>
          <Text style={s.smallBtnText}>{checking ? "Checking…" : "Check now"}</Text>
        </Pressable>
      </View>

      <TargetEditor basePrice={item.basePrice} type={type} value={value} onType={setType} onValue={setValue} />
      {type === "percent" && <Text style={s.meta}>% off is worked out from {formatMoney(item.basePrice)}, the price when you added it.</Text>}
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      <Pressable style={s.primaryBtn} onPress={saveTarget}><Text style={s.primaryBtnText}>Save target</Text></Pressable>

      <Text style={s.label}>Price history</Text>
      {history.map((h, idx) => (
        <View key={`${h.t}-${idx}`} style={s.historyRow}>
          <Text style={s.meta}>{new Date(h.t).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}</Text>
          <Text style={s.historyPrice}>{formatMoney(h.p)}</Text>
        </View>
      ))}

      <Pressable onPress={remove} style={{ alignSelf: "center", padding: 8 }}><Text style={{ color: C.danger }}>Stop watching</Text></Pressable>
    </Sheet>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.meta}>{label}</Text>
      <Text style={s.statValue}>{value}</Text>
    </View>
  );
}

function SettingsSheet({ settings, onClose, onChange }: { settings: Settings; onClose: () => void; onChange: (s: Settings) => void }) {
  const [bgOk, setBgOk] = useState<boolean | null>(null);

  const setInterval = async (h: Settings["intervalHours"]) => {
    onChange({ ...settings, intervalHours: h });
    setBgOk(await scheduleBackgroundChecks(h).catch(() => false));
  };

  const toggleLock = async (on: boolean) => {
    if (on) {
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      if (!enrolled) return Alert.alert("No screen lock", "Set up a fingerprint, face or PIN in your phone's settings first.");
      const r = await LocalAuthentication.authenticateAsync({ promptMessage: "Confirm to turn on the lock" });
      if (!r.success) return;
    }
    onChange({ ...settings, lockEnabled: on });
  };

  const testNotification = async () => {
    const ok = await setupNotifications().catch(() => false);
    if (!ok) return Alert.alert("Notifications are off", "Allow notifications for TellMe in your phone's settings.");
    await Notifications.scheduleNotificationAsync({ content: { title: "TellMe test", body: "Sale alerts will look like this." }, trigger: null });
  };

  return (
    <Sheet title="Settings" onClose={onClose}>
      <Text style={s.label}>Check prices automatically every</Text>
      <View style={s.segment}>
        {([6, 12, 24] as const).map((h) => (
          <Pressable key={h} style={[s.segmentBtn, settings.intervalHours === h && s.segmentOn]} onPress={() => setInterval(h)}>
            <Text style={[s.segmentText, settings.intervalHours === h && s.segmentTextOn]}>{h} hours</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.meta}>Android decides the exact time and may delay checks in battery saver. Pull down on the list to check now.</Text>
      {bgOk === false && <Text style={{ color: C.warn }}>Background checks are restricted on this phone. Allow TellMe to run in the background in battery settings.</Text>}

      <View style={[s.row, { marginTop: 8 }]}>
        <View style={s.fill}>
          <Text style={s.label}>Lock with fingerprint or PIN</Text>
          <Text style={s.meta}>Asks to unlock when you open the app.</Text>
        </View>
        <Switch value={settings.lockEnabled} onValueChange={toggleLock} trackColor={{ true: C.accent }} />
      </View>

      <Pressable style={s.smallBtn} onPress={testNotification}><Text style={s.smallBtnText}>Send a test notification</Text></Pressable>

      <Text style={s.label}>Privacy</Text>
      <Text style={s.meta}>
        Your list stays on this phone. There's no account, server, ads or tracking. The app only contacts the store pages you add, over secure (https) links, to read their prices.
      </Text>
    </Sheet>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  title: { fontSize: 28, fontWeight: "800", color: C.text },
  subtitle: { color: C.muted, marginTop: 2 },
  ghostBtn: { paddingVertical: 8, paddingHorizontal: 12 },
  ghostBtnText: { color: C.accent, fontWeight: "600", fontSize: 15 },
  card: { flexDirection: "row", gap: 12, backgroundColor: C.card, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: C.line },
  thumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: C.bg },
  thumbText: { color: C.muted, fontWeight: "700" },
  store: { color: C.muted, fontSize: 12, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.4 },
  itemName: { color: C.text, fontSize: 16, fontWeight: "600", marginTop: 2 },
  price: { color: C.text, fontSize: 20, fontWeight: "800", marginTop: 4 },
  off: { color: C.accent, fontWeight: "700", marginLeft: 8, marginTop: 4 },
  meta: { color: C.muted, fontSize: 13, marginTop: 2 },
  pill: { fontSize: 12, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: "hidden" },
  fab: { position: "absolute", right: 16, bottom: 28, backgroundColor: C.accent, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 999, elevation: 4 },
  fabText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  empty: { backgroundColor: C.card, borderRadius: 14, padding: 20, gap: 8, borderWidth: 1, borderColor: C.line },
  emptyTitle: { fontSize: 18, fontWeight: "700", color: C.text },
  emptyText: { color: C.muted, fontSize: 15, lineHeight: 21 },
  sheetBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: "92%" },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: C.text },
  label: { fontWeight: "700", color: C.text, fontSize: 15 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.text, backgroundColor: "#fff" },
  smallBtn: { borderWidth: 1, borderColor: C.accent, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 14, alignItems: "center", marginLeft: 0 },
  smallBtnText: { color: C.accent, fontWeight: "700" },
  primaryBtn: { backgroundColor: C.accent, borderRadius: 12, paddingVertical: 14, alignItems: "center", paddingHorizontal: 24 },
  primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  found: { backgroundColor: C.accentSoft, borderRadius: 12, padding: 12, gap: 6 },
  segment: { flexDirection: "row", backgroundColor: C.bg, borderRadius: 10, padding: 3 },
  segmentBtn: { flex: 1, paddingVertical: 9, alignItems: "center", borderRadius: 8 },
  segmentOn: { backgroundColor: C.card, elevation: 1 },
  segmentText: { color: C.muted, fontWeight: "600" },
  segmentTextOn: { color: C.text },
  statsRow: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, backgroundColor: C.bg, borderRadius: 10, padding: 10 },
  statValue: { fontSize: 17, fontWeight: "800", color: C.text, marginTop: 2 },
  historyRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line },
  historyPrice: { fontWeight: "600", color: C.text },
  lockTitle: { fontSize: 20, fontWeight: "700", color: C.text, marginBottom: 16 },
});
