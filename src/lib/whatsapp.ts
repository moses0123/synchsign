import "server-only";
import { getDb } from "./db";
import { decryptSecret, getSettings, type WaKind, type WaParam, type WhatsAppSettings } from "./settings";
import { formatDestination, normalizePhone } from "./phone";
import type { Recipient } from "./types";

/** Values that can be dropped into a template's {{1}}, {{2}}… */
export interface WaValues {
  recipientName?: string; senderName?: string; title?: string; action?: string; link?: string; code?: string; minutes?: number | string;
}


/** Does this recipient get WhatsApp messages (and email)? Default: email only, or both once a number is added. */
export function channelsFor(r: Pick<Recipient, "phone" | "notify">) {
  const notify = r.notify ?? (r.phone ? "both" : "email");
  return { email: notify !== "whatsapp" || !r.phone, whatsapp: Boolean(r.phone) && notify !== "email" };
}

function valueFor(p: WaParam, v: WaValues, orgName: string) {
  switch (p) {
    case "recipientName": return v.recipientName ?? "";
    case "recipientFirstName": return (v.recipientName ?? "").trim().split(/\s+/)[0] ?? "";
    case "senderName": return v.senderName ?? "";
    case "orgName": return orgName;
    case "title": return v.title ?? "";
    case "action": return v.action ?? "sign";
    case "link": return v.link ?? "";
    case "code": return v.code ?? "";
    case "minutes": return v.minutes != null ? String(v.minutes) : "";
    default: return "";
  }
}

/** The JSON body MarichiTalks expects (matches the cURL from the API campaign's "Key & cURL"). */
export function buildPayload(wa: WhatsAppSettings, apiKey: string, kind: WaKind, phone: string, values: WaValues, orgName: string) {
  const m = wa.messages[kind];
  return {
    apiKey,
    campaignId: m.campaignId,
    destination: formatDestination(phone, wa.numberFormat),
    userName: values.recipientName ?? "",
    templateParams: m.params.map((p) => valueFor(p, values, orgName)),
    campaignName: m.campaignId,
    source: wa.source || "SyncSign",
    media: {}, buttons: [], carouselCards: [], location: {}, attributes: {}, paramsFallbackValue: {},
  };
}


async function log(entry: { to: string; kind: WaKind | "test"; campaignId: string; status: "sent" | "failed" | "skipped"; error?: string; response?: string; envelopeId?: unknown }) {
  try { await (await getDb()).collection("whatsapp_log").insertOne({ ...entry, at: new Date() }); } catch { /* best effort */ }
}

export async function whatsappReady(kind?: WaKind) {
  const { whatsapp: wa } = await getSettings();
  if (!wa.enabled || !wa.apiKeyEnc || !wa.endpoint) return false;
  return kind ? wa.messages[kind].enabled && Boolean(wa.messages[kind].campaignId) : true;
}

/**
 * Send one WhatsApp template message. Never throws (unless `throwOnError` for the admin test);
 * every attempt is written to the WhatsApp log with the provider's answer.
 */
export async function sendWhatsApp(kind: WaKind, rawPhone: string | null | undefined, values: WaValues, opts: { test?: boolean; throwOnError?: boolean; envelopeId?: unknown } = {}) {
  const settings = await getSettings();
  const wa = settings.whatsapp;
  const m = wa.messages[kind];
  const phone = normalizePhone(rawPhone, wa.countryCode);
  const fail = async (status: "failed" | "skipped", error: string, response?: string) => {
    await log({ to: phone ?? String(rawPhone ?? ""), kind: opts.test ? "test" : kind, campaignId: m.campaignId, status, error, response, envelopeId: opts.envelopeId });
    if (opts.throwOnError) throw new Error(error);
    return { ok: false as const, error };
  };
  if (!phone) return fail("skipped", "No valid WhatsApp number");
  if (!wa.enabled && !opts.test) return fail("skipped", "WhatsApp is turned off in admin settings");
  if (!m.enabled && !opts.test) return fail("skipped", "This WhatsApp message is turned off in admin settings");
  if (!m.campaignId) return fail("skipped", "No campaign ID set for this message");
  const apiKey = decryptSecret(wa.apiKeyEnc);
  if (!apiKey) return fail("failed", wa.apiKeyEnc ? "The saved API key can't be read on this server (AUTH_SECRET is different from where it was saved). Paste the key again in Admin → WhatsApp." : "No WhatsApp API key saved");

  const body = buildPayload(wa, apiKey, kind, phone, values, settings.branding.orgName || "SyncSign");
  try {
    const res = await fetch(wa.endpoint, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15_000), cache: "no-store",
    });
    const text = (await res.text()).slice(0, 1000);
    let json: Record<string, unknown> | null = null;
    try { json = JSON.parse(text) as Record<string, unknown>; } catch { /* not JSON */ }
    const providerError =
      (json && (json.success === false || json.ok === false || /^(error|failed|fail)$/i.test(String(json.status ?? "")) || (json.error && json.error !== null)))
        ? String((json.message ?? json.error ?? json.status ?? "Rejected by WhatsApp provider") as string)
        : null;
    if (!res.ok || providerError) return fail("failed", providerError ?? `HTTP ${res.status}${text ? ` — ${text.slice(0, 200)}` : ""}`, text);
    await log({ to: phone, kind: opts.test ? "test" : kind, campaignId: m.campaignId, status: "sent", response: text, envelopeId: opts.envelopeId });
    return { ok: true as const };
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "TimeoutError" ? "WhatsApp provider didn't answer within 15 seconds" : e.message) : String(e);
    return fail("failed", msg);
  }
}
