import { NextResponse } from "next/server";
import { HttpError, clientIp, route } from "@/lib/auth";
import { actionable, dispatch, serialize } from "@/lib/envelope";
import { loadOwned, type Ctx } from "@/lib/owned";
import { logAudit } from "@/lib/audit";
import { mailEnabled } from "@/lib/mail";
import { channelsFor, whatsappReady } from "@/lib/whatsapp";
import { saveContacts } from "@/lib/contacts";
import { applyPolicy, verificationPolicyFor } from "@/lib/verification";
import { getDb } from "@/lib/db";
import { twoFactorRequired } from "@/lib/two-factor";
import type { User } from "@/lib/types";

export const POST = route(async (req: Request, { params }: Ctx) => {
  const { env, col, me } = await loadOwned((await params).id);
  if (env.status !== "draft") throw new HttpError(409, "This envelope was already sent");
  const sender = await (await getDb()).collection<User>("users").findOne({ _id: me.oid }, { projection: { email: 1, twoFactor: 1 } });
  if (sender && !sender.twoFactor?.enabled && (await twoFactorRequired(sender)))
    throw new HttpError(403, "Your administrator requires two-factor sign-in. Turn it on in Settings → Security, then send this envelope.");
  const signers = env.recipients.filter(actionable);
  if (!signers.length) throw new HttpError(400, "Add at least one signer or approver");
  for (const r of env.recipients.filter((x) => x.role === "signer")) {
    if (!env.fields.some((f) => f.recipientId === r.id)) throw new HttpError(400, `Add at least one field for ${r.name}`);
  }
  // Enforce the email-verification policy at send time (admin may have changed it since the draft was made)
  const policy = await verificationPolicyFor(env.ownerId);
  env.recipients = env.recipients.map((r) => ({ ...r, verifyEmail: applyPolicy(policy, r) }));
  const mailOn = await mailEnabled();
  const waVerify = await whatsappReady("verification");
  if (env.recipients.some((r) => r.verifyEmail && !(r.phone && waVerify)) && !mailOn) {
    throw new HttpError(400, "Identity verification needs email to be set up, but email sending is off. Ask your admin to turn it on, add WhatsApp numbers for these recipients, or switch verification off.");
  }
  const waInvite = await whatsappReady("invite");
  const waOnly = env.recipients.filter((r) => r.role !== "cc" && channelsFor(r).whatsapp && !channelsFor(r).email);
  if (waOnly.length && !waInvite) {
    throw new HttpError(400, `WhatsApp isn't set up yet, so ${waOnly.map((r) => r.name).join(", ")} wouldn't get the link. Switch them to Email or Both, or ask your admin to finish Admin → WhatsApp.`);
  }
  await col.updateOne({ _id: env._id }, { $set: { recipients: env.recipients } });
  const now = new Date();
  env.status = "sent";
  env.sentAt = now;
  await col.updateOne({ _id: env._id }, { $set: { status: "sent", sentAt: now, updatedAt: now } });
  await logAudit(env._id, "sent", { actor: me.name, email: me.email, ip: clientIp(req), details: `${signers.length} recipient(s), ${env.signingOrder} order` });
  await dispatch(env);
  await saveContacts(me.oid, env.recipients.filter((r) => r.email !== me.email));
  const self = env.recipients.find((r) => r.email === me.email && actionable(r) && r.status === "sent");
  return NextResponse.json({ ok: true, mail: mailOn, selfLink: self ? `/sign/${self.token}` : null, envelope: serialize(env) });
});
