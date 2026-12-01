import { NextResponse } from "next/server";
import { HttpError, clientIp, route } from "@/lib/auth";
import { actionable, dispatch, envelopes, finalize, isDone } from "@/lib/envelope";
import { logAudit } from "@/lib/audit";
import { mails, APP_URL } from "@/lib/mail";
import { loadSigner, type TokenCtx } from "@/lib/signer";
import { getDb } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";
import { buildEvidence, evidenceInput, evidenceSummary } from "@/lib/evidence";
import { getSettings } from "@/lib/settings";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(async (req: Request, { params }: TokenCtx) => {
  const { token } = await params;
  const { env, r } = await loadSigner(req, token);
  if (env.status !== "sent") throw new HttpError(409, `This envelope is ${env.status}`);
  if (r.status !== "sent" && r.status !== "viewed") throw new HttpError(409, r.status === "pending" ? "It isn't your turn to sign yet" : "You've already completed this document");

  const body = (await req.json()) as { values: Record<string, string>; adopt?: { signature?: string; initials?: string }; evidence?: unknown };
  const { values = {}, adopt } = body;
  const ev = evidenceInput.safeParse(body.evidence);
  if (!ev.success) throw new HttpError(400, "Couldn't read your device details. Refresh the page and try again.");
  const { signing } = await getSettings();
  if (signing.locationCapture === "required" && (ev.data?.geoStatus !== "captured" || !ev.data.geo))
    throw new HttpError(400, "This document requires your location. Allow location access in your browser, then finish again.");
  const mine = env.fields.filter((f) => f.recipientId === r.id);
  const set: Record<string, unknown> = {};
  const arrayFilters: Record<string, unknown>[] = [{ "me.token": token }];
  mine.forEach((f, i) => {
    let v = (values[f.id] ?? "").toString();
    if ((f.type === "signature" || f.type === "initials") && v && !/^data:image\/(png|jpeg);base64,/.test(v)) throw new HttpError(400, "Invalid signature image");
    if (v.length > 600_000) throw new HttpError(413, "Signature image is too large");
    if (f.type === "checkbox") v = v === "true" ? "true" : "";
    if (f.required && !v) throw new HttpError(400, `Please complete all required fields (${f.label || f.type})`);
    set[`fields.$[f${i}].value`] = v || null;
    arrayFilters.push({ [`f${i}.id`]: f.id });
  });

  const now = new Date();
  const newStatus = r.role === "approver" ? "approved" : "signed";
  const ip = clientIp(req);
  set["recipients.$[me].status"] = newStatus;
  set["recipients.$[me].completedAt"] = now;
  set["recipients.$[me].ip"] = ip;
  const evidence = await buildEvidence(req, env, r, ev.data, ip, {
    locationMode: signing.locationCapture,
    hasSignatureFields: mine.some((f) => f.type === "signature" || f.type === "initials"),
  });
  set["recipients.$[me].evidence"] = evidence;
  set.updatedAt = now;

  const col = await envelopes();
  const res = await col.updateOne(
    { _id: env._id, status: "sent", recipients: { $elemMatch: { token, status: { $in: ["sent", "viewed"] } } } },
    { $set: set }, { arrayFilters },
  );
  if (!res.modifiedCount) throw new HttpError(409, "This document was already completed or changed. Refresh and try again.");

  await logAudit(env._id, newStatus, { actor: r.name, email: r.email, ip, ua: req.headers.get("user-agent") ?? undefined, details: `${mine.length} field(s) completed` });

  const sum = evidenceSummary(evidence);
  await logAudit(env._id, "evidence", { actor: r.name, email: r.email, ip, details: `Location: ${sum.location} · Connection: ${sum.ipLocation} · Device: ${sum.device}` });
  if (evidence.geoStatus === "denied") await logAudit(env._id, "location_declined", { actor: r.name, email: r.email, ip, details: "Signer declined to share their location" });
  if (evidence.risk.level !== "low") await logAudit(env._id, "risk_flagged", { actor: "SyncSign", email: r.email, details: `Risk ${sum.risk}` });

  if (r.email !== env.ownerEmail) await notifyOwner(env, newStatus, r.name);
  if (evidence.risk.level === "high" && r.email !== env.ownerEmail) {
    await notifyOwner(env, "risk", r.name);
    await mails.riskAlert(env.ownerEmail, env.title, r.name, "High", evidence.risk.flags.map((f) => f.label), `${APP_URL()}/app/envelopes/${env._id}`);
  }

  // Let signed-in users keep the signature they just adopted
  if (adopt && (adopt.signature || adopt.initials)) {
    const db = await getDb();
    const $s: Record<string, string> = {};
    if (adopt.signature?.startsWith("data:image/")) $s.signature = adopt.signature;
    if (adopt.initials?.startsWith("data:image/")) $s.initials = adopt.initials;
    if (Object.keys($s).length) await db.collection("users").updateOne({ email: r.email, signature: { $in: [null, undefined] } }, { $set: $s });
  }

  const fresh = (await col.findOne({ _id: env._id }))!;
  const allDone = fresh.recipients.filter(actionable).every(isDone);
  if (allDone) {
    const lock = await col.updateOne({ _id: env._id, status: "sent", finalizing: { $ne: true } } as never, { $set: { finalizing: true } } as never);
    if (lock.modifiedCount) await finalize(fresh);
  } else {
    if (r.email !== env.ownerEmail) await mails.signerDone(env.ownerEmail, env.title, r.name, `${APP_URL()}/app/envelopes/${env._id}`);
    await dispatch(fresh);
  }
  return NextResponse.json({ ok: true, completed: allDone });
});
