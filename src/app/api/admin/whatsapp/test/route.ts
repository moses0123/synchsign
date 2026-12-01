import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { requireAdmin } from "@/lib/admin";
import { APP_URL } from "@/lib/mail";
import { getSettings, WA_KINDS } from "@/lib/settings";
import { normalizePhone } from "@/lib/phone";
import { sendWhatsApp } from "@/lib/whatsapp";

const schema = z.object({ kind: z.enum(WA_KINDS as [string, ...string[]]), phone: z.string().trim().min(5).max(40) });

/** Send one message with sample values so the admin can check the campaign, parameters and number format. */
export const POST = route(async (req: Request) => {
  const me = await requireAdmin();
  const p = schema.safeParse(await req.json());
  if (!p.success) throw new HttpError(400, "Enter the WhatsApp number to send the test to");
  const { whatsapp } = await getSettings(true);
  if (!normalizePhone(p.data.phone, whatsapp.countryCode)) throw new HttpError(400, "That doesn't look like a phone number. Include the country code, e.g. +260 977 123 456");
  try {
    await sendWhatsApp(p.data.kind as (typeof WA_KINDS)[number], p.data.phone, {
      recipientName: me.name, senderName: me.name, title: "SyncSign test document", action: "sign",
      link: `${APP_URL()}/verify`, code: "123456", minutes: 10,
    }, { test: true, throwOnError: true });
  } catch (e) {
    throw new HttpError(502, e instanceof Error ? e.message : "The WhatsApp provider rejected the message");
  }
  return NextResponse.json({ ok: true });
});
