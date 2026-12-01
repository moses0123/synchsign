import { ObjectId } from "mongodb";
import { HttpError, clientIp, route } from "@/lib/auth";
import { isAdmin, startAdminSession } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { verifyTicket } from "@/lib/session";
import { checkLock, clearFailures, recordFailure } from "@/lib/rate-limit";
import { checkSecondFactor } from "@/lib/two-factor";
import type { User } from "@/lib/types";

export const POST = route(async (req: Request) => {
  const { ticket, code } = (await req.json()) as { ticket?: string; code?: string };
  const uid = await verifyTicket(ticket, "2fa-admin");
  if (!uid) throw new HttpError(401, "Your sign-in took too long. Enter your password again.");
  const ip = clientIp(req);
  const key = `admin-2fa:${uid}`;
  const locked = checkLock(key);
  if (locked) throw new HttpError(429, `Too many wrong codes. Try again in ${locked} minute${locked === 1 ? "" : "s"}.`);
  if (!code?.trim()) throw new HttpError(400, "Enter the code from your authenticator app");

  const db = await getDb();
  const user = await db.collection<User>("users").findOne({ _id: new ObjectId(uid) });
  if (!user || user.disabled || !(await isAdmin(uid, user.email))) throw new HttpError(403, "This account isn't an administrator.");
  const result = await checkSecondFactor(user._id, code.trim());
  if (!result.ok) {
    const left = recordFailure(key);
    await db.collection("admin_audit").insertOne({ action: "login_failed", email: user.email, ip, at: new Date(), reason: "bad_2fa_code" });
    throw new HttpError(401, "error" in result && result.error ? result.error : left > 0 ? "That code isn't right. Use the newest code in your app." : "Too many wrong codes. Try again in 15 minutes.");
  }
  clearFailures(key);
  return startAdminSession(user, ip, req.headers.get("user-agent"), result.method === "recovery" ? "password+recovery_code" : "password+authenticator");
});
