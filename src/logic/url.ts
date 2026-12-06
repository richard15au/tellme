// Link validation. Only public HTTPS links are accepted, so the app never
// sends requests to your home network, plain-HTTP pages or odd schemes.

const MAX_URL_LENGTH = 2048;

export type UrlCheck = { ok: true; url: string; host: string } | { ok: false; reason: string };

/** Pulls the first https link out of shared text such as "Check this out https://..." */
export function extractUrl(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  return match[0].replace(/[),.;!?]+$/, "");
}

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  // Any bare IP address is refused: real shops use domain names.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  if (h.includes(":")) return true; // IPv6 literal
  if (!h.includes(".")) return true; // single-label names like "router"
  return false;
}

export function checkUrl(raw: string): UrlCheck {
  const text = (raw || "").trim();
  if (!text) return { ok: false, reason: "Paste or share a product link." };
  if (text.length > MAX_URL_LENGTH) return { ok: false, reason: "That link is too long." };
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    return { ok: false, reason: "That doesn't look like a web link." };
  }
  if (parsed.protocol !== "https:") return { ok: false, reason: "Only secure (https) links are allowed." };
  if (parsed.username || parsed.password) return { ok: false, reason: "Links with login details aren't allowed." };
  if (isPrivateHost(parsed.hostname)) return { ok: false, reason: "Only public shop websites are allowed." };
  parsed.hash = "";
  return { ok: true, url: parsed.toString(), host: parsed.hostname.toLowerCase() };
}

const STORE_NAMES: Record<string, string> = {
  "chemistwarehouse.com.au": "Chemist Warehouse",
  "kmart.com.au": "Kmart",
  "woolworths.com.au": "Woolworths",
  "coles.com.au": "Coles",
  "bigw.com.au": "BIG W",
  "target.com.au": "Target",
  "jbhifi.com.au": "JB Hi-Fi",
  "bunnings.com.au": "Bunnings",
  "harveynorman.com.au": "Harvey Norman",
  "officeworks.com.au": "Officeworks",
  "myer.com.au": "Myer",
  "davidjones.com": "David Jones",
  "priceline.com.au": "Priceline",
  "aldi.com.au": "ALDI",
  "amazon.com.au": "Amazon AU",
  "ebay.com.au": "eBay AU",
  "thegoodguys.com.au": "The Good Guys",
  "rebelsport.com.au": "rebel",
  "catch.com.au": "Catch",
  "adorebeauty.com.au": "Adore Beauty",
  "mecca.com": "MECCA",
  "sephora.com.au": "Sephora",
  "anaconda.com.au": "Anaconda",
  "supercheapauto.com.au": "Supercheap Auto",
  "dusk.com.au": "dusk",
  "theiconic.com.au": "THE ICONIC",
};

export function storeName(host: string): string {
  const h = host.toLowerCase().replace(/^www\.|^m\./, "");
  for (const domain of Object.keys(STORE_NAMES)) {
    if (h === domain || h.endsWith("." + domain)) return STORE_NAMES[domain];
  }
  return h;
}
