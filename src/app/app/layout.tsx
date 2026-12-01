import { redirect } from "next/navigation";
import { ObjectId } from "mongodb";
import { getSession, isDisabled } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { twoFactorRequired } from "@/lib/two-factor";
import type { User } from "@/lib/types";
import { AppShell } from "@/components/app-shell";
import { Suspended } from "@/components/suspended";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await getSession();
  if (!s) redirect("/login");
  if (await isDisabled(s.uid)) return <Suspended />;
  const admin = await isAdmin(s.uid, s.email);
  const u = await (await getDb()).collection<User>("users").findOne({ _id: new ObjectId(s.uid) }, { projection: { email: 1, twoFactor: 1 } });
  const needs2fa = Boolean(u && !u.twoFactor?.enabled && (await twoFactorRequired(u)));
  return <AppShell user={{ name: s.name, email: s.email }} isAdmin={admin} needs2fa={needs2fa}>{children}</AppShell>;
}
