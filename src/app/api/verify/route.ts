import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { HttpError, route } from "@/lib/auth";
import { envelopes } from "@/lib/envelope";
import { embeddedEnvelopeId, pageFingerprints, sha256 } from "@/lib/pdf";

export const runtime = "nodejs";

export const POST = route(async (req: Request) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a PDF to verify");
  if (file.size > 30 * 1024 * 1024) throw new HttpError(413, "File too large");
  const buf = Buffer.from(await file.arrayBuffer());
  const hash = sha256(buf);
  const col = await envelopes();
  const env = await col.findOne({ $or: [{ completedHash: hash }, { certificateHash: hash }, { originalHash: hash }, { legacyCompletedHash: hash }] }, { projection: { _id: 1, completedHash: 1, certificateHash: 1, legacyCompletedHash: 1 } });
  if (env) return NextResponse.json({ match: true, hash, id: env._id.toString(), kind: env.completedHash === hash || (env as { legacyCompletedHash?: string }).legacyCompletedHash === hash ? "signed" : env.certificateHash === hash ? "certificate" : "original" });

  // No exact match. Is it an altered copy of a signed SyncSign document? Compare page by page.
  const pages = await pageFingerprints(buf).catch(() => null);
  if (!pages) return NextResponse.json({ match: false, hash, readable: false });
  let source = pages.length ? await col.findOne({ completedPageHashes: { $in: pages } }, { projection: { _id: 1, title: 1, completedPageHashes: 1 } }) : null;
  if (!source) {
    const embedded = await embeddedEnvelopeId(buf);
    if (embedded) source = await col.findOne({ _id: new ObjectId(embedded), completedPageHashes: { $type: "array" } }, { projection: { _id: 1, title: 1, completedPageHashes: 1 } });
  }
  if (!source?.completedPageHashes) return NextResponse.json({ match: false, hash });

  const expected = source.completedPageHashes;
  const changed: number[] = [];
  for (let i = 0; i < Math.min(expected.length, pages.length); i++) if (expected[i] !== pages[i]) changed.push(i + 1);
  const unchangedContent = !changed.length && expected.length === pages.length;
  return NextResponse.json({
    match: false, hash,
    tampered: {
      id: source._id.toString(), title: source.title,
      expectedPages: expected.length, uploadedPages: pages.length,
      changedPages: changed,
      addedPages: Math.max(0, pages.length - expected.length), removedPages: Math.max(0, expected.length - pages.length),
      // Same page content, different bytes: re-saved or metadata edited, but nothing visible changed
      contentIntact: unchangedContent,
    },
  });
});
