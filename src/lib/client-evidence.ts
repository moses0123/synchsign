/* Browser-side evidence collection for the signing page. Never throws. */

export type GeoResult =
  | { status: "captured"; lat: number; lng: number; accuracy: number | null }
  | { status: "denied" | "unavailable" | "timeout" | "unsupported" };

export function getLocation(timeoutMs = 12_000, maximumAge = 30_000): Promise<GeoResult> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve({ status: "unsupported" });
    let settled = false;
    const done = (r: GeoResult) => { if (!settled) { settled = true; resolve(r); } };
    const guard = setTimeout(() => done({ status: "timeout" }), timeoutMs + 1500);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(guard); done({ status: "captured", lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null }); },
      (e) => { clearTimeout(guard); done({ status: e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable" }); },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge },
    );
  });
}

function deviceId() {
  try {
    const k = "ss_device_id";
    let id = localStorage.getItem(k);
    if (!id || !/^[a-zA-Z0-9-]{8,64}$/.test(id)) {
      id = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(k, id);
    }
    return id;
  } catch { return null; }
}

async function sha256Hex(s: string) {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    // Non-secure context fallback: simple 64-bit FNV-style hash, hex
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619); h2 = Math.imul(h2 ^ s.charCodeAt(i), 2246822507); }
    return ((h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0")).repeat(2);
  }
}

function canvasTrait() {
  try {
    const c = document.createElement("canvas"); c.width = 220; c.height = 40;
    const g = c.getContext("2d"); if (!g) return "";
    g.textBaseline = "top"; g.font = "16px Arial"; g.fillStyle = "#0284c7"; g.fillRect(4, 4, 60, 20);
    g.fillStyle = "#334155"; g.fillText("SyncSign ✓ 2026", 8, 10);
    return c.toDataURL().slice(-64);
  } catch { return ""; }
}

export async function collectDevice() {
  const n = navigator as Navigator & { deviceMemory?: number; userAgentData?: { platform?: string } };
  let timezone: string | null = null;
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null; } catch { /* ignore */ }
  const screenStr = typeof screen !== "undefined" ? `${screen.width}x${screen.height}@${window.devicePixelRatio || 1}` : null;
  const platform = n.userAgentData?.platform || n.platform || null;
  const traits = [n.userAgent, platform, n.language, (n.languages || []).join(","), timezone, screenStr, screen?.colorDepth, n.hardwareConcurrency, n.deviceMemory, n.maxTouchPoints, canvasTrait()].join("|");
  return {
    fingerprint: (await sha256Hex(traits)).slice(0, 32),
    deviceId: deviceId(),
    timezone, language: n.language ?? null, screen: screenStr, platform,
    webdriver: Boolean(n.webdriver),
  };
}
