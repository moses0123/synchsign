import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/db";
import { HttpError, clientIp, route, setSessionCookie } from "@/lib/auth";
import { verifyTicket } from "@/lib/session";
import { checkLock, clearFailures, recordFailure } from "@/lib/rate-limit";
import { checkSecondFactor } from "@/lib/two-factor";
import type { User } from "@/lib/types";

/** Second step of signing in: the code from the authenticator app (or a recovery code). */
export const POST = route(async (req: Request) => {
  const { ticket, code } = (await req.json()) as { ticket?: string; code?: string };
  const uid = await verifyTicket(ticket, "2fa-app");
  if (!uid) throw new HttpError(401, "Your sign-in took too long. Enter your password again.");
  const key = `2fa:${uid}`;
  const locked = checkLock(key);
  if (locked) throw new HttpError(429, `Too many wrong codes. Try again in ${locked} minute${locked === 1 ? "" : "s"}.`);
  if (!code?.trim()) throw new HttpError(400, "Enter the code from your authenticator app");

  const db = await getDb();
  const user = await db.collection<User>("users").findOne({ _id: new ObjectId(uid) });
  if (!user || user.disabled) throw new HttpError(403, "This account can't sign in. Contact your administrator.");
  const result = await checkSecondFactor(user._id, code.trim());
  if (!result.ok) {
    const left = recordFailure(key);
    throw new HttpError(401, "error" in result && result.error ? result.error : left > 0 ? "That code isn't right. Use the newest code in your app." : "Too many wrong codes. Try again in 15 minutes.");
  }
  clearFailures(key);
  await db.collection("users").updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  if (result.method === "recovery") await db.collection("admin_audit").insertOne({ action: "recovery_code_used", email: user.email, ip: clientIp(req), at: new Date(), area: "app" });
  const res = NextResponse.json({ ok: true, usedRecovery: result.method === "recovery", recoveryLeft: result.method === "recovery" ? result.left : undefined });
  return setSessionCookie(res, { uid: user._id.toString(), email: user.email, name: user.name });
});
