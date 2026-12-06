// Shows startup and runtime errors on screen instead of letting the app close,
// so problems can be reported with a screenshot.
import { Component, ReactNode, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";

type Listener = (message: string) => void;
let lastError: string | null = null;
const listeners = new Set<Listener>();

export function reportError(error: unknown, where: string): void {
  const e = error as { message?: string; stack?: string } | undefined;
  lastError = `${where}: ${e?.message ?? String(error)}\n\n${e?.stack ?? ""}`.slice(0, 4000);
  listeners.forEach((l) => l(lastError!));
}

/** Catch fatal JavaScript errors so the app shows them instead of closing. */
export function installGlobalHandler(): void {
  const g = globalThis as any;
  const utils = g.ErrorUtils;
  if (!utils?.setGlobalHandler) return;
  const previous = utils.getGlobalHandler?.();
  utils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    if (isFatal) reportError(error, "Fatal error");
    else previous?.(error, isFatal);
  });
}

export function ErrorScreen({ message }: { message: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: "#fff" }} contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 12 }}>
      <Text style={{ fontSize: 22, fontWeight: "800", color: "#B91C1C" }}>TellMe hit a problem</Text>
      <Text style={{ fontSize: 15, color: "#374151" }}>Take a screenshot of this screen and send it to whoever is helping you fix the app.</Text>
      <Pressable
        onPress={async () => { await Clipboard.setStringAsync(message).catch(() => {}); setCopied(true); }}
        style={{ alignSelf: "flex-start", borderWidth: 1, borderColor: "#0E7C66", borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14 }}
      >
        <Text style={{ color: "#0E7C66", fontWeight: "700" }}>{copied ? "Copied" : "Copy error text"}</Text>
      </Pressable>
      <View style={{ backgroundColor: "#F3F4F6", borderRadius: 10, padding: 12 }}>
        <Text selectable style={{ fontFamily: "monospace", fontSize: 12, color: "#111827" }}>{message}</Text>
      </View>
    </ScrollView>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: lastError };
  private listener: Listener = (message) => this.setState({ message });
  componentDidMount() { listeners.add(this.listener); }
  componentWillUnmount() { listeners.delete(this.listener); }
  static getDerivedStateFromError(error: unknown) {
    const e = error as { message?: string; stack?: string };
    return { message: `Screen error: ${e?.message ?? String(error)}\n\n${e?.stack ?? ""}`.slice(0, 4000) };
  }
  render() {
    return this.state.message ? <ErrorScreen message={this.state.message} /> : this.props.children;
  }
}

/** Fallback root used when the app code itself fails to load. */
export function makeLoadFailureRoot(error: unknown) {
  reportError(error, "Startup error");
  const message = lastError!;
  return function LoadFailure() {
    const [m, setM] = useState(message);
    useEffect(() => { const l: Listener = setM; listeners.add(l); return () => { listeners.delete(l); }; }, []);
    return <ErrorScreen message={m} />;
  };
}
