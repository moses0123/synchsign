import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { getDb } from "@/lib/db";
import { HttpError, requireUser, route } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { otpauthUrl } from "@/lib/totp";
import { checkSecondFactor, confirmEnrollment, disableTwoFactor, regenerateRecovery, startEnrollment, twoFactorStatus } from "@/lib/two-factor";
import { checkLock, clearFailures, recordFailure } from "@/lib/rate-limit";
import type { User } from "@/lib/types";

async function me() {
  const s = await requireUser();
  const u = await (await getDb()).collection<User>("users").findOne({ _id: s.oid });
  if (!u) throw new HttpError(401, "Account not found");
  return u;
}

export const GET = route(async () => {
  const u = await me();
  return NextResponse.json(await twoFactorStatus(u));
});

export const POST = route(async (req: Request) => {
  const u = await me();
  const body = (await req.json()) as { action?: string; code?: string; password?: string };
  const key = `2fa-manage:${u._id}`;
  const locked = checkLock(key);
  if (locked) throw new HttpError(429, `Too many attempts. Try again in ${locked} minute${locked === 1 ? "" : "s"}.`);
  const fail = (msg: string) => { recordFailure(key); return new HttpError(400, msg); };

  switch (body.action) {
    case "start": {
      const secret = await startEnrollment(u._id);
      const issuer = (await getSettings()).branding.orgName || "SyncSign";
      const url = otpauthUrl(issuer, u.email, secret);
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: "M" });
      return NextResponse.json({ secret: secret.match(/.{1,4}/g)!.join(" "), otpauth: url, qr });
    }
    case "confirm": {
      const r = await confirmEnrollment(u._id, body.code ?? "");
      if (!r.ok) throw fail(r.error);
      clearFailures(key);
      await (await getDb()).collection("admin_audit").insertOne({ action: "2fa_enabled", email: u.email, at: new Date() });
      return NextResponse.json({ ok: true, recoveryCodes: r.recoveryCodes });
    }
    case "recovery": {
      if (!u.twoFactor?.enabled) throw new HttpError(400, "Two-factor sign-in isn't on");
      const ok = await checkSecondFactor(u._id, body.code ?? "");
      if (!ok.ok) throw fail("Enter a current code from your authenticator app to create new recovery codes.");
      clearFailures(key);
      return NextResponse.json({ ok: true, recoveryCodes: await regenerateRecovery(u._id) });
    }
    case "disable": {
      if (!u.twoFactor?.enabled) return NextResponse.json({ ok: true });
      if ((await twoFactorStatus(u)).required) throw new HttpError(403, "Your administrator requires two-factor sign-in, so it can't be turned off.");
      if (!body.password || !(await bcrypt.compare(body.password, u.passwordHash))) throw fail("Your password isn't right.");
      const ok = await checkSecondFactor(u._id, body.code ?? "");
      if (!ok.ok) throw fail("Enter a current code from your authenticator app (or a recovery code).");
      clearFailures(key);
      await disableTwoFactor(u._id);
      await (await getDb()).collection("admin_audit").insertOne({ action: "2fa_disabled", email: u.email, at: new Date(), by: "self" });
      return NextResponse.json({ ok: true });
    }
    default:
      throw new HttpError(400, "Unknown action");
  }
});
