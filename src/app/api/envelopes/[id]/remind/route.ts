import { NextResponse } from "next/server";
import { HttpError, route } from "@/lib/auth";
import { loadOwned, type Ctx } from "@/lib/owned";
import { logAudit } from "@/lib/audit";
import { deliverReminder } from "@/lib/deliver";
import { signLink } from "@/lib/envelope";

export const POST = route(async (_req: Request, { params }: Ctx) => {
  const { env, col, me } = await loadOwned((await params).id);
  if (env.status !== "sent") throw new HttpError(409, "Only in-progress envelopes can be reminded");
  const waiting = env.recipients.filter((r) => r.status === "sent" || r.status === "viewed");
  const now = new Date();
  let emailedCount = 0;
  for (const r of waiting) {
    const d = await deliverReminder(env, r, signLink(r), `Reminder to ${r.name}`);
    if (d.any) emailedCount++;
    r.lastReminderAt = now;
    await logAudit(env._id, "reminded", { actor: me.name, email: r.email, details: d.summary });
  }
  await col.updateOne({ _id: env._id }, { $set: { recipients: env.recipients, updatedAt: now } });
  if (waiting.length && !emailedCount) throw new HttpError(502, "The reminder couldn't be sent. Check the Email and WhatsApp logs in the admin portal for the reason, or copy the signing link and send it yourself.");
  return NextResponse.json({ ok: true, count: waiting.length, emailed: emailedCount });
});
