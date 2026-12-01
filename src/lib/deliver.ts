import "server-only";
import { mails } from "./mail";
import { channelsFor, sendWhatsApp } from "./whatsapp";
import type { Envelope, Recipient } from "./types";

/**
 * Send a message to a recipient on every channel they're set up for (email, WhatsApp or both)
 * and describe what actually happened, for the audit trail.
 */
type Result = { any: boolean; email: boolean | null; whatsapp: boolean | null; whatsappError?: string; summary: string };

function summarize(what: string, email: boolean | null, wa: boolean | null, waError?: string): Result {
  const okParts: string[] = [], badParts: string[] = [];
  if (email === true) okParts.push("emailed"); else if (email === false) badParts.push("email NOT sent (see Admin → Email log)");
  if (wa === true) okParts.push("sent on WhatsApp"); else if (wa === false) badParts.push(`WhatsApp NOT sent${waError ? ` — ${waError}` : ""}`);
  const summary = `${what} ${okParts.length ? okParts.join(" and ") : ""}${okParts.length && badParts.length ? "; " : ""}${badParts.join("; ")}`.replace(/\s+/g, " ").trim();
  return { any: email === true || wa === true, email, whatsapp: wa, whatsappError: waError, summary };
}

export async function deliverInvite(env: Pick<Envelope, "_id" | "ownerName" | "title" | "message">, r: Recipient, link: string) {
  const ch = channelsFor(r);
  const email = ch.email ? await mails.invite(r.email, r.name, env.ownerName, env.title, env.message, link, r.role) : null;
  const wa = ch.whatsapp ? await sendWhatsApp("invite", r.phone, { recipientName: r.name, senderName: env.ownerName, title: env.title, action: r.role === "approver" ? "approve" : "sign", link }, { envelopeId: env._id }) : null;
  return summarize(`Signing link (${r.role})`, email, wa ? wa.ok : null, wa && !wa.ok ? wa.error : undefined);
}

export async function deliverReminder(env: Pick<Envelope, "_id" | "ownerName" | "title">, r: Recipient, link: string, label = "Reminder") {
  const ch = channelsFor(r);
  const email = ch.email ? await mails.reminder(r.email, r.name, env.ownerName, env.title, link) : null;
  const wa = ch.whatsapp ? await sendWhatsApp("reminder", r.phone, { recipientName: r.name, senderName: env.ownerName, title: env.title, action: r.role === "approver" ? "approve" : "sign", link }, { envelopeId: env._id }) : null;
  return summarize(label, email, wa ? wa.ok : null, wa && !wa.ok ? wa.error : undefined);
}

export async function deliverCompleted(env: Pick<Envelope, "_id" | "ownerName" | "title">, r: Pick<Recipient, "name" | "email" | "phone" | "notify">, link: string) {
  const ch = channelsFor(r);
  const email = ch.email ? await mails.completed(r.email, r.name, env.title, link) : null;
  const wa = ch.whatsapp ? await sendWhatsApp("completed", r.phone, { recipientName: r.name, senderName: env.ownerName, title: env.title, link }, { envelopeId: env._id }) : null;
  return summarize("Completed documents", email, wa ? wa.ok : null, wa && !wa.ok ? wa.error : undefined);
}
