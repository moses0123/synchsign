import { strToU8, zipSync, type Zippable } from "fflate";
import { route } from "@/lib/auth";
import { readFile } from "@/lib/db";
import { loadOwned, type Ctx } from "@/lib/owned";
import { getAudit, logAudit } from "@/lib/audit";
import { evidenceSummary } from "@/lib/evidence";
import { APP_URL } from "@/lib/mail";
import { sha256 } from "@/lib/pdf";

export const runtime = "nodejs";
export const maxDuration = 60;

const csvCell = (v: unknown) => {
  const s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One ZIP with everything needed to prove what happened: documents, audit trail and per-signer evidence. */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const { me, env } = await loadOwned((await params).id);
  const envId = env._id.toString();
  const base = env.title.replace(/[^\w .()-]/g, "_").slice(0, 80) || "envelope";
  const files: Zippable = {};
  const manifest: { file: string; sha256: string; bytes: number; description: string }[] = [];
  const add = (name: string, data: Uint8Array, description: string) => {
    files[name] = [data, { level: name.endsWith(".pdf") ? 0 : 6 }];
    manifest.push({ file: name, sha256: sha256(data), bytes: data.length, description });
  };

  if (env.completedFileId) add(`${base} (signed).pdf`, new Uint8Array(await readFile(env.completedFileId)), "Signed document with every field burned in");
  if (env.certificateFileId) add(`${base} - Certificate of Completion.pdf`, new Uint8Array(await readFile(env.certificateFileId)), "Certificate of Completion (separate file)");
  add(`${base} (original).pdf`, new Uint8Array(await readFile(env.fileId)), "Document exactly as uploaded, before anyone signed");

  const audit = await getAudit(env._id);
  const header = ["time_utc", "action", "actor", "email", "ip", "user_agent", "details"];
  const csv = [header.join(","), ...audit.map((a) => [a.at, a.action, a.actor, a.email, a.ip, a.ua, a.details].map(csvCell).join(","))].join("\r\n");
  add("audit-log.csv", strToU8(csv), "Every recorded event, oldest first");

  const recipients = env.recipients.map((r) => ({
    name: r.name, email: r.email, role: r.role, order: r.order, status: r.status,
    sentAt: r.sentAt ?? null, viewedAt: r.viewedAt ?? null, completedAt: r.completedAt ?? null,
    declineReason: r.declineReason ?? null,
    identity: { emailCode: Boolean(r.verifyEmail), emailVerifiedAt: r.emailVerifiedAt ?? null, accessCode: Boolean(r.accessCode) },
    ip: r.ip ?? null,
    evidence: r.evidence ?? null,
  }));
  const evidence = {
    generatedAt: new Date(), generatedBy: me.email,
    envelope: {
      id: envId, title: env.title, status: env.status, sender: { name: env.ownerName, email: env.ownerEmail },
      createdAt: env.createdAt, sentAt: env.sentAt ?? null, completedAt: env.completedAt ?? null, signingOrder: env.signingOrder, pages: env.pages.length,
      verifyUrl: `${APP_URL()}/verify/${envId}`,
      hashes: { original: env.originalHash, signed: env.completedHash ?? null, certificate: env.certificateHash ?? null, signedPages: env.completedPageHashes ?? null },
    },
    recipients,
  };
  add("evidence.json", strToU8(JSON.stringify(evidence, null, 2)), "Machine-readable evidence for every recipient");

  const lines: string[] = [
    `SYNCSIGN EVIDENCE PACK`,
    `======================`,
    ``,
    `Document:     ${env.title}`,
    `Envelope ID:  ${envId}`,
    `Status:       ${env.status}`,
    `Sender:       ${env.ownerName} <${env.ownerEmail}>`,
    `Created:      ${env.createdAt.toUTCString()}`,
    `Completed:    ${env.completedAt ? new Date(env.completedAt).toUTCString() : "—"}`,
    `Verify:       ${APP_URL()}/verify/${envId}`,
    `Generated:    ${new Date().toUTCString()} by ${me.email}`,
    ``,
    `SIGNERS`,
    `-------`,
  ];
  for (const r of env.recipients) {
    lines.push(``, `${r.name} <${r.email}> — ${r.role}, ${r.status}`);
    lines.push(`  Completed:   ${r.completedAt ? new Date(r.completedAt).toUTCString() : "—"}`);
    lines.push(`  Identity:    ${[r.verifyEmail ? (r.emailVerifiedAt ? "email code verified" : "email code") : "", r.accessCode ? "access code" : ""].filter(Boolean).join(" + ") || "signing link only"}`);
    if (r.evidence) {
      const s = evidenceSummary(r.evidence);
      lines.push(`  IP address:  ${r.evidence.ip}`, `  Location:    ${s.location}`, `  Connection:  ${s.ipLocation}`, `  Device:      ${s.device}`, `  Fingerprint: ${r.evidence.device.fingerprint}`, `  Risk:        ${s.risk}`);
    }
  }
  lines.push(``, `FILES IN THIS PACK`, `------------------`);
  for (const m of manifest) lines.push(``, m.file, `  ${m.description}`, `  SHA-256 ${m.sha256}`);
  lines.push(``, `To check a PDF later, upload it at ${APP_URL()}/verify — any change to a signed page is detected.`);
  files["README.txt"] = strToU8(lines.join("\r\n"));
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));

  const zip = zipSync(files, { mtime: new Date() });
  await logAudit(env._id, "downloaded", { actor: me.name, email: me.email, details: "Evidence pack downloaded" });
  const name = `${base} - Evidence pack.zip`;
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
});
