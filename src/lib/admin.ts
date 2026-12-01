import "server-only";
import { ObjectId } from "mongodb";
import { cookies } from "next/headers";
import { HttpError, isDisabled } from "./auth";
import { NextResponse } from "next/server";
import { ADMIN_COOKIE, ADMIN_SESSION_HOURS, signAdminSession, verifyAdminSession } from "./session";
import { getDb } from "./db";
import type { User } from "./types";

const envAdmins = () => (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

/**
 * Who is an admin:
 *  - anyone listed in ADMIN_EMAILS, or
 *  - users with role "admin" in the database, or
 *  - if there are no admins at all yet, the first account ever created (bootstrap).
 */
export async function isAdmin(uid: string, email: string) {
  if (envAdmins().includes(email.toLowerCase())) return true;
  const users = (await getDb()).collection<User>("users");
  const me = await users.findOne({ _id: new ObjectId(uid) }, { projection: { role: 1, disabled: 1 } });
  if (!me || me.disabled) return false;
  if (me.role === "admin") return true;
  if (envAdmins().length) return false;
  const anyAdmin = await users.findOne({ role: "admin" }, { projection: { _id: 1 } });
  if (anyAdmin) return false;
  const first = await users.find({}, { projection: { _id: 1 } }).sort({ createdAt: 1, _id: 1 }).limit(1).next();
  if (first && first._id.equals(me._id)) {
    await users.updateOne({ _id: me._id }, { $set: { role: "admin" } });
    return true;
  }
  return false;
}

/** The signed-in admin portal session, re-checked against the database (role may have been removed). */
export async function getAdminSession() {
  const s = await verifyAdminSession((await cookies()).get(ADMIN_COOKIE)?.value);
  if (!s) return null;
  if ((await isDisabled(s.uid)) || !(await isAdmin(s.uid, s.email))) return null;
  return { ...s, oid: new ObjectId(s.uid) };
}

export async function requireAdmin() {
  const me = await getAdminSession();
  if (!me) throw new HttpError(401, "Your admin session has ended. Please sign in to the admin portal again.");
  return me;
}

/** Start an admin portal session (after password — and two-factor, when on — have been checked). */
export async function startAdminSession(user: Pick<User, "_id" | "email" | "name">, ip: string, ua: string | null, method: string) {
  const db = await getDb();
  await db.collection("users").updateOne({ _id: user._id }, { $set: { lastAdminLoginAt: new Date() } });
  await db.collection("admin_audit").insertOne({ action: "login", email: user.email, ip, ua, at: new Date(), method });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, await signAdminSession({ uid: user._id.toString(), email: user.email, name: user.name }), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: ADMIN_SESSION_HOURS * 3600,
  });
  return res;
}
