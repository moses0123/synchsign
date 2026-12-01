import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { requireAdmin } from "@/lib/admin";
import { encryptSecret, getSettings, publicSettings, saveSettings } from "@/lib/settings";
import { getDb } from "@/lib/db";
import type { User } from "@/lib/types";

export const GET = route(async () => {
  await requireAdmin();
  return NextResponse.json({ settings: publicSettings(await getSettings(true)), envSmtp: Boolean(process.env.SMTP_HOST) });
});

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #0284c7");
const waMessage = z.object({
  enabled: z.boolean(),
  campaignId: z.string().trim().max(120).regex(/^[A-Za-z0-9_-]*$/, "Campaign IDs use letters, numbers, _ and - only"),
  params: z.array(z.enum(["recipientName", "recipientFirstName", "senderName", "orgName", "title", "action", "link", "code", "minutes", "blank"])).max(20),
  templateText: z.string().max(2000),
});
const schema = z.object({
  email: z.object({
    enabled: z.boolean(), host: z.string().trim().max(200), port: z.number().int().min(1).max(65535),
    security: z.enum(["ssl", "starttls", "none"]), user: z.string().trim().max(200),
    password: z.string().max(500).optional(), clearPassword: z.boolean().optional(),
    fromName: z.string().trim().max(120), fromEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid From address")]),
    replyTo: z.union([z.literal(""), z.string().trim().email("Enter a valid Reply-To address")]), provider: z.string().max(40),
  }).partial().optional(),
  whatsapp: z.object({
    enabled: z.boolean(),
    endpoint: z.string().trim().url("Enter the full API address, starting with https://").max(300),
    apiKey: z.string().trim().max(300).optional(), clearApiKey: z.boolean().optional(),
    source: z.string().trim().max(60),
    countryCode: z.string().trim().regex(/^\d{1,4}$/, "Country code is digits only, e.g. 260"),
    numberFormat: z.enum(["intl", "plus"]),
    messages: z.object({ invite: waMessage, reminder: waMessage, completed: waMessage, verification: waMessage }),
  }).partial().optional(),
  notifications: z.object({ invite: z.boolean(), reminder: z.boolean(), signerDone: z.boolean(), completed: z.boolean(), declined: z.boolean(), voided: z.boolean(), riskAlert: z.boolean() }).partial().optional(),
  signing: z.object({
    defaultReminderDays: z.number().int().min(1).max(60).nullable(), defaultExpiryDays: z.number().int().min(1).max(365).nullable(),
    maxUploadMB: z.number().int().min(1).max(50), allowDecline: z.boolean(), consentText: z.string().trim().min(10).max(1000),
    emailVerification: z.enum(["off", "optional", "required"]), emailVerificationDefault: z.boolean(),
    locationCapture: z.enum(["off", "optional", "required"]),
  }).partial().optional(),
  access: z.object({
    registration: z.enum(["open", "domains", "closed"]),
    allowedDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Enter domains like company.com")).max(50),
    twoFactor: z.enum(["optional", "admins", "everyone"]),
  }).partial().optional(),
  branding: z.object({ orgName: z.string().trim().min(1).max(80), supportEmail: z.union([z.literal(""), z.string().trim().email()]), emailFooter: z.string().trim().max(400), emailAccent: hex }).partial().optional(),
});

export const PATCH = route(async (req: Request) => {
  const me = await requireAdmin();
  const p = schema.safeParse(await req.json());
  if (!p.success) throw new HttpError(400, p.error.issues[0]?.message ?? "Invalid settings");
  const { email, whatsapp, ...rest } = p.data;
  const patch: Record<string, unknown> = { ...rest };
  if (whatsapp) {
    const { apiKey, clearApiKey, ...w } = whatsapp;
    const out: Record<string, unknown> = { ...w };
    if (clearApiKey) out.apiKeyEnc = null;
    else if (apiKey) out.apiKeyEnc = encryptSecret(apiKey);
    const current = (await getSettings(true)).whatsapp;
    if (w.enabled && !(apiKey || (current.apiKeyEnc && !clearApiKey))) throw new HttpError(400, "Paste your MarichiTalks API key before turning WhatsApp on");
    patch.whatsapp = out;
  }
  if (email) {
    const { password, clearPassword, ...e } = email;
    const out: Record<string, unknown> = { ...e };
    if (clearPassword) out.passEnc = null;
    else if (password) out.passEnc = encryptSecret(password);
    const current = (await getSettings(true)).email;
    if (e.enabled && !(e.host ?? current.host)) throw new HttpError(400, "Enter and save the SMTP server details before turning email on");
    patch.email = out;
  }
  if (rest.access?.twoFactor && rest.access.twoFactor !== "optional") {
    // Don't let an admin lock themselves (and everyone) out of the portal
    const self = await (await getDb()).collection<User>("users").findOne({ _id: me.oid }, { projection: { twoFactor: 1 } });
    if (!self?.twoFactor?.enabled) throw new HttpError(400, "Turn on two-factor sign-in for your own account first (SyncSign → Settings → Security), then require it here.");
  }
  const saved = await saveSettings(patch, me.email);
  return NextResponse.json({ settings: publicSettings(saved) });
});
