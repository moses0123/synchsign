import "server-only";
import { z } from "zod";
import { getDb } from "./db";
import { APP_URL } from "./mail";
import type { DeviceInfo, Envelope, GeoPoint, GeoStatus, IpLocation, Recipient, RiskAssessment, RiskFlag, SigningEvidence } from "./types";

/* ───────────────────────── What the signing page sends ───────────────────────── */

export const evidenceInput = z.object({
  device: z.object({
    fingerprint: z.string().regex(/^[a-f0-9]{16,128}$/),
    deviceId: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/).nullable().optional(),
    timezone: z.string().max(64).nullable().optional(),
    language: z.string().max(32).nullable().optional(),
    screen: z.string().max(32).nullable().optional(),
    platform: z.string().max(64).nullable().optional(),
    webdriver: z.boolean().optional(),
  }),
  geoStatus: z.enum(["captured", "denied", "unavailable", "timeout", "unsupported", "off"]),
  geo: z.object({
    lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
    accuracy: z.number().min(0).max(1e7).nullable().optional(),
  }).nullable().optional(),
  elapsedMs: z.number().min(0).max(1e10).optional(), // time on the page before finishing
}).optional();
export type EvidenceInput = z.infer<typeof evidenceInput>;

/* ───────────────────────── Browser / OS from the user agent ───────────────────────── */

export function parseUserAgent(ua: string): Pick<DeviceInfo, "browser" | "os" | "type"> {
  const v = (re: RegExp) => ua.match(re)?.[1]?.split(".")[0];
  let browser = "Unknown browser";
  if (/EdgA?\/|Edg\//.test(ua)) browser = `Edge ${v(/EdgA?\/([\d.]+)/) ?? ""}`;
  else if (/OPR\/|Opera/.test(ua)) browser = `Opera ${v(/OPR\/([\d.]+)/) ?? ""}`;
  else if (/SamsungBrowser\//.test(ua)) browser = `Samsung Internet ${v(/SamsungBrowser\/([\d.]+)/) ?? ""}`;
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = `Firefox ${v(/(?:Firefox|FxiOS)\/([\d.]+)/) ?? ""}`;
  else if (/CriOS\//.test(ua)) browser = `Chrome ${v(/CriOS\/([\d.]+)/) ?? ""}`;
  else if (/Chrome\//.test(ua)) browser = `Chrome ${v(/Chrome\/([\d.]+)/) ?? ""}`;
  else if (/Safari\//.test(ua) && /Version\//.test(ua)) browser = `Safari ${v(/Version\/([\d.]+)/) ?? ""}`;

  let os = "Unknown OS";
  if (/Windows NT 10|Windows NT 11/.test(ua)) os = "Windows 10/11";
  else if (/Windows NT/.test(ua)) os = "Windows";
  else if (/iPhone|iPad|iPod/.test(ua)) os = `iOS ${ua.match(/OS (\d+)[_.]/)?.[1] ?? ""}`;
  else if (/Android/.test(ua)) os = `Android ${ua.match(/Android ([\d]+)/)?.[1] ?? ""}`;
  else if (/Mac OS X/.test(ua)) os = "macOS";
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Linux/.test(ua)) os = "Linux";

  let type: DeviceInfo["type"] = "desktop";
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) type = "tablet";
  else if (/Mobi|iPhone|iPod|Android/.test(ua)) type = "mobile";
  if (!ua) type = "unknown";
  return { browser: browser.trim(), os: os.trim(), type };
}

export const deviceLabel = (d: Pick<DeviceInfo, "browser" | "os" | "type">) => `${d.browser} on ${d.os}${d.type !== "desktop" && d.type !== "unknown" ? ` (${d.type})` : ""}`;

/* ───────────────────────── Location from the IP address ───────────────────────── */

const COUNTRY = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (code?: string | null) => {
  if (!code) return null;
  try { return COUNTRY.of(code.toUpperCase()) ?? code; } catch { return code; }
};

/** Vercel (and Cloudflare) add the caller's approximate location as request headers — no lookup needed. */
export function ipLocationFrom(req: Request): IpLocation | null {
  const h = req.headers;
  const dec = (s: string | null) => { if (!s) return null; try { return decodeURIComponent(s); } catch { return s; } };
  const country = h.get("x-vercel-ip-country") || h.get("cf-ipcountry");
  if (!country || country === "XX") return null;
  const num = (s: string | null) => (s && !Number.isNaN(Number(s)) ? Number(s) : null);
  return {
    country: country.toUpperCase(),
    region: dec(h.get("x-vercel-ip-country-region")),
    city: dec(h.get("x-vercel-ip-city")),
    timezone: h.get("x-vercel-ip-timezone"),
    lat: num(h.get("x-vercel-ip-latitude")), lng: num(h.get("x-vercel-ip-longitude")),
  };
}

export const ipLocationLabel = (l?: IpLocation | null) =>
  l ? [l.city, l.region && l.region !== l.city && !/^[A-Z0-9]{1,3}$/i.test(l.region) ? l.region : null, countryName(l.country)].filter(Boolean).join(", ") : null;

/* ───────────────────────── GPS → readable address ───────────────────────── */

/** Reverse-geocode with OpenStreetMap Nominatim. Best effort: a slow or failed lookup never blocks signing. */
export async function reverseGeocode(lat: number, lng: number): Promise<{ address: string | null; countryCode: string | null }> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&addressdetails=1&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, {
      headers: { "User-Agent": `SyncSign/1.0 (+${APP_URL()})`, "Accept-Language": "en" },
      signal: AbortSignal.timeout(4000), cache: "no-store",
    });
    if (!res.ok) return { address: null, countryCode: null };
    const j = (await res.json()) as { display_name?: string; address?: Record<string, string> };
    const a = j.address ?? {};
    const parts = [
      [a.house_number, a.road].filter(Boolean).join(" ") || a.pedestrian || a.neighbourhood,
      a.suburb || a.quarter,
      a.city || a.town || a.village || a.municipality || a.county,
      a.state,
      a.country,
    ].filter(Boolean);
    const address = parts.length >= 2 ? Array.from(new Set(parts)).join(", ") : j.display_name ?? null;
    return { address, countryCode: a.country_code ? a.country_code.toUpperCase() : null };
  } catch {
    return { address: null, countryCode: null };
  }
}

/* ───────────────────────── Device history ───────────────────────── */

type DeviceRow = { email: string; deviceId: string | null; fingerprint: string; label: string; firstSeen: Date; lastSeen: Date; count: number };

async function deviceHistory(email: string, device: DeviceInfo) {
  const col = (await getDb()).collection<DeviceRow>("signer_devices");
  const sameDevice = device.deviceId ? { $or: [{ deviceId: device.deviceId }, { fingerprint: device.fingerprint }] } : { fingerprint: device.fingerprint };
  const [mine, knownHere, othersHere] = await Promise.all([
    col.countDocuments({ email }),
    col.findOne({ email, ...sameDevice }),
    device.deviceId
      ? col.distinct("email", { deviceId: device.deviceId, email: { $ne: email }, lastSeen: { $gte: new Date(Date.now() - 30 * 86400_000) } })
      : Promise.resolve([] as string[]),
  ]);
  return { firstTimeSigner: mine === 0, newDevice: mine > 0 && !knownHere, othersOnDevice: othersHere as string[] };
}

async function rememberDevice(email: string, device: DeviceInfo) {
  const col = (await getDb()).collection<DeviceRow>("signer_devices");
  const now = new Date();
  const key = device.deviceId ? { email, deviceId: device.deviceId } : { email, fingerprint: device.fingerprint, deviceId: null };
  await col.updateOne(key, {
    $set: { fingerprint: device.fingerprint, label: deviceLabel(device), lastSeen: now },
    $setOnInsert: { firstSeen: now }, $inc: { count: 1 },
  }, { upsert: true });
}

/* ───────────────────────── Risk ───────────────────────── */

/** UTC offset in minutes for an IANA zone at a given moment (null if the zone is unknown). */
function offsetOf(tz: string, at = new Date()) {
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(at).find((x) => x.type === "timeZoneName")?.value ?? "";
    const m = p.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    if (!m) return p === "GMT" ? 0 : null;
    return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  } catch { return null; }
}

export function riskLevel(score: number): RiskAssessment["level"] {
  return score >= 50 ? "high" : score >= 20 ? "medium" : "low";
}

/* ───────────────────────── Put it all together ───────────────────────── */

export async function buildEvidence(req: Request, env: Envelope, r: Recipient, input: EvidenceInput, ip: string, opts: { locationMode: "off" | "optional" | "required"; hasSignatureFields: boolean }): Promise<SigningEvidence> {
  const ua = req.headers.get("user-agent") ?? "";
  const parsed = parseUserAgent(ua);
  const now = new Date();
  const device: DeviceInfo = {
    ...parsed, ua: ua.slice(0, 400),
    fingerprint: input?.device.fingerprint ?? "unknown",
    deviceId: input?.device.deviceId ?? null,
    timezone: input?.device.timezone ?? null, language: input?.device.language ?? null,
    screen: input?.device.screen ?? null, platform: input?.device.platform ?? null,
  };

  // Location
  const geoStatus: GeoStatus = opts.locationMode === "off" ? "off" : input?.geoStatus ?? "unsupported";
  let geo: GeoPoint | null = null;
  if (opts.locationMode !== "off" && geoStatus === "captured" && input?.geo) {
    const { address, countryCode } = await reverseGeocode(input.geo.lat, input.geo.lng);
    geo = {
      lat: Math.round(input.geo.lat * 1e6) / 1e6, lng: Math.round(input.geo.lng * 1e6) / 1e6,
      accuracy: input.geo.accuracy != null ? Math.round(input.geo.accuracy) : null,
      address, countryCode, country: countryName(countryCode), at: now,
    };
  }
  const ipLocation = ipLocationFrom(req);

  // History
  const known = input ? await deviceHistory(r.email, device) : { firstTimeSigner: true, newDevice: false, othersOnDevice: [] as string[] };
  const opened = r.viewedAt ? (now.getTime() - new Date(r.viewedAt).getTime()) : null;
  const elapsed = input?.elapsedMs ?? null;
  const secondsToSign = elapsed != null ? Math.round(elapsed / 1000) : opened != null ? Math.round(opened / 1000) : null;

  // Signals
  const flags: RiskFlag[] = [];
  const add = (code: string, label: string, weight: number) => flags.push({ code, label, weight });

  if (input?.device.webdriver) add("automation", "The browser reported it is being controlled by automation software", 40);

  const sameEnvelope = env.recipients.filter((x) => x.id !== r.id && x.email !== r.email && x.evidence?.device &&
    ((device.deviceId && x.evidence.device.deviceId === device.deviceId) || (x.evidence.device.fingerprint === device.fingerprint && x.evidence.ip === ip)));
  if (sameEnvelope.length) add("shared_device", `Signed on the same device as ${sameEnvelope.map((x) => x.name).join(", ")}`, 30);
  else if (known.othersOnDevice.length) add("device_other_signer", `This device was used by ${known.othersOnDevice.length === 1 ? "another signer" : `${known.othersOnDevice.length} other signers`} in the last 30 days`, 15);

  if (known.newDevice) add("new_device", "First time this signer has used this device", 15);

  if (geo?.countryCode && ipLocation?.country && geo.countryCode !== ipLocation.country)
    add("geo_ip_mismatch", `GPS location (${countryName(geo.countryCode)}) and internet connection (${countryName(ipLocation.country)}) are in different countries`, 25);

  if (device.timezone && ipLocation?.timezone) {
    const a = offsetOf(device.timezone, now), b = offsetOf(ipLocation.timezone, now);
    if (a != null && b != null && a !== b) add("timezone_mismatch", `Device time zone (${device.timezone}) doesn't match the connection's location (${ipLocation.timezone}) — possible VPN or proxy`, 20);
  }

  if (opts.locationMode === "optional" && geoStatus !== "captured") add("no_location", geoStatus === "denied" ? "Signer declined to share their location" : "Location could not be determined", 10);
  if (geo?.accuracy != null && geo.accuracy > 5000) add("approximate_location", `Location is approximate (±${Math.round(geo.accuracy / 1000)} km)`, 5);

  if (opts.hasSignatureFields && secondsToSign != null && secondsToSign < 8) add("fast", `Completed ${secondsToSign} second${secondsToSign === 1 ? "" : "s"} after opening the document`, 15);

  const score = Math.min(100, flags.reduce((s, f) => s + f.weight, 0));
  if (input) await rememberDevice(r.email, device);

  return {
    at: now, ip, geoStatus, geo, ipLocation, device,
    newDevice: known.newDevice, firstTimeSigner: known.firstTimeSigner, secondsToSign,
    risk: { score, level: riskLevel(score), flags: flags.sort((a, b) => b.weight - a.weight) },
  };
}

/** One-line summaries used in the audit trail and certificate. */
export function evidenceSummary(e: SigningEvidence) {
  const loc = e.geo
    ? `${e.geo.address ?? `${e.geo.lat}, ${e.geo.lng}`} (GPS ${e.geo.lat}, ${e.geo.lng}${e.geo.accuracy != null ? ` ±${e.geo.accuracy} m` : ""})`
    : e.geoStatus === "off" ? "not requested" : e.geoStatus === "denied" ? "declined by signer" : "not available";
  return {
    location: loc,
    ipLocation: ipLocationLabel(e.ipLocation) ?? "unknown",
    device: `${deviceLabel(e.device)}${e.newDevice ? " · new device" : ""}`,
    risk: `${e.risk.level[0]!.toUpperCase()}${e.risk.level.slice(1)} (${e.risk.score}/100)${e.risk.flags.length ? ` — ${e.risk.flags.map((f) => f.label).join("; ")}` : ""}`,
  };
}
