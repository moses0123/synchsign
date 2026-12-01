import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { HttpError, clientIp, route } from "@/lib/auth";
import { isAdmin, startAdminSession } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { signTicket } from "@/lib/session";
import { checkLock, clearFailures, recordFailure } from "@/lib/rate-limit";
import { twoFactorRequired } from "@/lib/two-factor";
import type { User } from "@/lib/types";

export const POST = route(async (req: Request) => {
  const { email: raw, password } = (await req.json()) as { email?: string; password?: string };
  const email = (raw ?? "").trim().toLowerCase();
  if (!email || !password) throw new HttpError(400, "Enter your email and password");
  const ip = clientIp(req);
  const key = `admin:${ip}:${email}`;
  const locked = checkLock(key);
  if (locked) throw new HttpError(429, `Too many attempts. Try again in ${locked} minute${locked === 1 ? "" : "s"}.`);

  const db = await getDb();
  const user = await db.collection<User>("users").findOne({ email });
  const valid = user && !user.disabled && (await bcrypt.compare(password, user.passwordHash));
  const admin = valid && (await isAdmin(user!._id.toString(), user!.email));
  if (!valid || !admin) {
    const left = recordFailure(key);
    await db.collection("admin_audit").insertOne({ action: "login_failed", email, ip, at: new Date(), reason: !valid ? "bad_credentials" : "not_admin" });
    throw new HttpError(401, left > 0 ? "Incorrect email or password, or this account isn't an administrator." : "Too many attempts. Try again in 15 minutes.");
  }
  clearFailures(key);

  if (user!.twoFactor?.enabled) return NextResponse.json({ twoFactor: true, ticket: await signTicket(user!._id.toString(), "2fa-admin") });
  if (await twoFactorRequired(user!)) {
    await db.collection("admin_audit").insertOne({ action: "login_failed", email, ip, at: new Date(), reason: "2fa_not_set_up" });
    throw new HttpError(403, "Two-factor sign-in is required for administrators. Sign in to SyncSign, open Settings → Security, turn on two-factor sign-in, then come back here.");
  }
  return startAdminSession(user!, ip, req.headers.get("user-agent"), "password");
});
