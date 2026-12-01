import "server-only";
import type { ObjectId } from "mongodb";
import { getDb } from "./db";
import { decryptSecret, encryptSecret, getSettings } from "./settings";
import { isAdmin } from "./admin";
import { hashRecovery, newRecoveryCodes, newSecret, verifyTotp } from "./totp";
import type { User } from "./types";

const users = async () => (await getDb()).collection<User>("users");

/** Does the workspace policy make an authenticator app mandatory for this person? */
export async function twoFactorRequired(user: Pick<User, "_id" | "email">) {
  const { access } = await getSettings();
  if (access.twoFactor === "everyone") return true;
  if (access.twoFactor === "admins") return isAdmin(user._id.toString(), user.email);
  return false;
}

export async function twoFactorStatus(user: Pick<User, "_id" | "email" | "twoFactor">) {
  const tf = user.twoFactor;
  return {
    enabled: Boolean(tf?.enabled),
    enabledAt: tf?.enabledAt ?? null,
    recoveryLeft: tf?.enabled ? tf.recovery.length : 0,
    required: await twoFactorRequired(user),
  };
}

/** Begin setup: a fresh secret kept as "pending" until the user proves their app shows the right code. */
export async function startEnrollment(uid: ObjectId) {
  const secret = newSecret();
  const col = await users();
  const u = await col.findOne({ _id: uid }, { projection: { twoFactor: 1 } });
  // twoFactor may be null, and Mongo can't set a dotted field inside null — replace the whole object when not yet enabled
  if (u?.twoFactor?.enabled) await col.updateOne({ _id: uid }, { $set: { "twoFactor.pendingEnc": encryptSecret(secret) } });
  else await col.updateOne({ _id: uid }, { $set: { twoFactor: { enabled: false, secretEnc: "", recovery: [], pendingEnc: encryptSecret(secret) } } });
  return secret;
}

export async function confirmEnrollment(uid: ObjectId, code: string) {
  const u = await (await users()).findOne({ _id: uid }, { projection: { twoFactor: 1 } });
  const pending = decryptSecret(u?.twoFactor?.pendingEnc);
  if (!pending) return { ok: false as const, error: "Setup expired. Start again." };
  const step = verifyTotp(pending, code);
  if (step == null) return { ok: false as const, error: "That code doesn't match. Check the time on your phone is set automatically, then try the newest code." };
  const codes = newRecoveryCodes();
  await (await users()).updateOne({ _id: uid }, {
    $set: { twoFactor: { enabled: true, secretEnc: encryptSecret(pending), recovery: codes.map(hashRecovery), lastStep: step, enabledAt: new Date(), pendingEnc: null } },
  });
  return { ok: true as const, recoveryCodes: codes };
}

export async function regenerateRecovery(uid: ObjectId) {
  const codes = newRecoveryCodes();
  await (await users()).updateOne({ _id: uid, "twoFactor.enabled": true }, { $set: { "twoFactor.recovery": codes.map(hashRecovery) } });
  return codes;
}

export async function disableTwoFactor(uid: ObjectId) {
  await (await users()).updateOne({ _id: uid }, { $set: { twoFactor: null } });
}

/**
 * Check a sign-in code: a 6-digit authenticator code, or a single-use recovery code.
 * Updates are conditional so the same code can't be used twice, even in parallel requests.
 */
export async function checkSecondFactor(uid: ObjectId, input: string) {
  const col = await users();
  const u = await col.findOne({ _id: uid }, { projection: { twoFactor: 1 } });
  const tf = u?.twoFactor;
  if (!tf?.enabled) return { ok: false as const };
  const digits = input.replace(/\D/g, "");
  if (digits.length === 6 && digits === input.replace(/\s/g, "")) {
    const secret = decryptSecret(tf.secretEnc);
    if (!secret) return { ok: false as const, error: "Your authenticator can't be read on this server (AUTH_SECRET changed). Use a recovery code, or ask an administrator to reset two-factor sign-in." };
    const step = verifyTotp(secret, digits, tf.lastStep ?? -1);
    if (step == null) return { ok: false as const };
    const res = await col.updateOne({ _id: uid, $or: [{ "twoFactor.lastStep": { $lt: step } }, { "twoFactor.lastStep": { $exists: false } }] }, { $set: { "twoFactor.lastStep": step } });
    return res.modifiedCount ? { ok: true as const, method: "authenticator" as const } : { ok: false as const };
  }
  const h = hashRecovery(input);
  const res = await col.updateOne({ _id: uid, "twoFactor.recovery": h }, { $pull: { "twoFactor.recovery": h } });
  if (!res.modifiedCount) return { ok: false as const };
  return { ok: true as const, method: "recovery" as const, left: Math.max(0, tf.recovery.length - 1) };
}
