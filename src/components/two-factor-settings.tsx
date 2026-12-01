"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, Download, KeyRound, Loader2, ShieldCheck, ShieldOff, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button, Modal, api } from "./ui";
import { cn, fmtDate } from "@/lib/utils";

interface Status { enabled: boolean; enabledAt: string | null; recoveryLeft: number; required: boolean }

function CodeInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <input autoFocus={autoFocus} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      className="input text-center font-mono text-xl tracking-[0.45em]" placeholder="••••••" aria-label="6-digit code" />
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const text = `SyncSign recovery codes\nCreated ${new Date().toUTCString()}\nEach code works once. Keep them somewhere safe.\n\n${codes.join("\n")}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "syncsign-recovery-codes.txt" });
    a.click(); URL.revokeObjectURL(url); setSaved(true);
  };
  return (
    <div>
      <p className="text-sm text-muted">If you lose your phone, each of these codes lets you sign in once. Save them now — they won&apos;t be shown again.</p>
      <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface-2 p-4 font-mono text-sm sm:grid-cols-2">
        {codes.map((c) => <span key={c} className="text-center tracking-wide">{c}</span>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={async () => { await navigator.clipboard.writeText(codes.join("\n")); setSaved(true); toast.success("Codes copied"); }}><Copy className="h-4 w-4" />Copy</Button>
        <Button variant="outline" size="sm" onClick={download}><Download className="h-4 w-4" />Download .txt</Button>
      </div>
      <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="h-4 w-4 accent-sky-600" />I&apos;ve saved my recovery codes</label>
      <Button className="mt-4" disabled={!saved} onClick={onDone}><Check className="h-4 w-4" />Done</Button>
    </div>
  );
}

export function TwoFactorSettings() {
  const params = useSearchParams();
  const router = useRouter();
  const ref = useRef<HTMLElement>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<null | { secret: string; qr: string }>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [modal, setModal] = useState<null | "disable" | "recovery">(null);
  const [pw, setPw] = useState("");

  const load = () => api<Status>("/api/me/2fa").then(setStatus).catch(() => {});
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (params.get("security") && status) setTimeout(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 200);
  }, [params, status]);

  async function start() {
    setBusy(true);
    try { setSetup(await api<{ secret: string; qr: string }>("/api/me/2fa", { method: "POST", json: { action: "start" } })); setCode(""); }
    catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  }
  async function confirm(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ recoveryCodes: string[] }>("/api/me/2fa", { method: "POST", json: { action: "confirm", code } });
      setSetup(null); setCodes(r.recoveryCodes); toast.success("Two-factor sign-in is on"); load(); router.refresh();
    } catch (err) { toast.error((err as Error).message); setCode(""); }
    setBusy(false);
  }
  async function disable() {
    setBusy(true);
    try { await api("/api/me/2fa", { method: "POST", json: { action: "disable", password: pw, code } }); toast.success("Two-factor sign-in turned off"); setModal(null); load(); router.refresh(); }
    catch (err) { toast.error((err as Error).message); }
    setBusy(false);
  }
  async function newCodes() {
    setBusy(true);
    try { const r = await api<{ recoveryCodes: string[] }>("/api/me/2fa", { method: "POST", json: { action: "recovery", code } }); setModal(null); setCodes(r.recoveryCodes); load(); }
    catch (err) { toast.error((err as Error).message); }
    setBusy(false);
  }
  const open = (m: "disable" | "recovery") => { setCode(""); setPw(""); setModal(m); };

  return (
    <section ref={ref} id="security" className={cn("card scroll-mt-20 p-5 sm:p-6", status?.required && !status.enabled && "border-amber-500/50")}>
      <div className="flex items-start gap-3">
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg", status?.enabled ? "bg-emerald-500/10 text-emerald-600" : "bg-surface-2 text-muted")}>
          {status?.enabled ? <ShieldCheck className="h-5 w-5" /> : <Smartphone className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display font-semibold">Two-factor sign-in</h2>
          <p className="mt-0.5 text-sm text-muted">After your password, enter a code from an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password.</p>
        </div>
        {status && <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", status.enabled ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-surface-2 text-muted")}>{status.enabled ? "On" : "Off"}</span>}
      </div>

      {!status && <Loader2 className="mt-4 h-5 w-5 animate-spin text-muted" />}

      {status?.required && !status.enabled && !setup && !codes && (
        <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm">Your administrator requires two-factor sign-in. Set it up to keep sending documents.</p>
      )}

      <AnimatePresence mode="wait">
        {codes ? (
          <motion.div key="codes" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-5 border-t border-line pt-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><KeyRound className="h-4 w-4 text-muted" />Your recovery codes</h3>
            <div className="mt-2"><RecoveryCodes codes={codes} onDone={() => setCodes(null)} /></div>
          </motion.div>
        ) : setup ? (
          <motion.form key="setup" onSubmit={confirm} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-5 grid gap-5 border-t border-line pt-5 sm:grid-cols-[200px_1fr]">
            <div className="mx-auto rounded-xl border border-line bg-white p-2"><img src={setup.qr} alt="QR code for your authenticator app" className="h-44 w-44" /></div>
            <div className="min-w-0">
              <ol className="space-y-2 text-sm">
                <li><span className="font-semibold">1.</span> In your authenticator app, add an account and scan this QR code.</li>
                <li className="text-muted">Can&apos;t scan? Enter this key instead:<span className="mt-1 block select-all break-all rounded-lg bg-surface-2 px-2.5 py-1.5 font-mono text-[13px] text-ink">{setup.secret}</span></li>
                <li><span className="font-semibold">2.</span> Enter the 6-digit code the app shows.</li>
              </ol>
              <div className="mt-3 max-w-[240px]"><CodeInput value={code} onChange={setCode} autoFocus /></div>
              <div className="mt-3 flex gap-2">
                <Button type="submit" loading={busy} disabled={code.length !== 6}>Turn on</Button>
                <Button type="button" variant="ghost" onClick={() => setSetup(null)}>Cancel</Button>
              </div>
            </div>
          </motion.form>
        ) : status && (
          <motion.div key="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4">
            {status.enabled ? (
              <>
                <p className="text-sm text-muted">On since {fmtDate(status.enabledAt)} · {status.recoveryLeft} recovery code{status.recoveryLeft === 1 ? "" : "s"} left{status.required ? " · required by your administrator" : ""}</p>
                {status.recoveryLeft <= 2 && <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">You&apos;re running low on recovery codes — create new ones.</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => open("recovery")}><KeyRound className="h-4 w-4" />New recovery codes</Button>
                  <Button variant="outline" size="sm" onClick={start} loading={busy}><Smartphone className="h-4 w-4" />Move to a new phone</Button>
                  {!status.required && <Button variant="ghost" size="sm" className="!text-rose-600" onClick={() => open("disable")}><ShieldOff className="h-4 w-4" />Turn off</Button>}
                </div>
              </>
            ) : (
              <Button onClick={start} loading={busy}><ShieldCheck className="h-4 w-4" />Set up two-factor sign-in</Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <Modal open={modal === "disable"} onClose={() => setModal(null)} title="Turn off two-factor sign-in"
        footer={<><Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button><Button variant="danger" onClick={disable} loading={busy} disabled={!pw || code.length < 6}>Turn off</Button></>}>
        <p className="mb-4 text-sm text-muted">Your account will be protected by your password only.</p>
        <div className="space-y-3">
          <input className="input" type="password" autoComplete="current-password" placeholder="Your password" value={pw} onChange={(e) => setPw(e.target.value)} />
          <input className="input font-mono" placeholder="Code from your app (or a recovery code)" value={code} onChange={(e) => setCode(e.target.value.trim())} autoComplete="one-time-code" />
        </div>
      </Modal>
      <Modal open={modal === "recovery"} onClose={() => setModal(null)} title="Create new recovery codes"
        footer={<><Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button><Button onClick={newCodes} loading={busy} disabled={code.length !== 6}>Create codes</Button></>}>
        <p className="mb-4 text-sm text-muted">Your old recovery codes will stop working. Enter a code from your authenticator app to continue.</p>
        <CodeInput value={code} onChange={setCode} autoFocus />
      </Modal>
    </section>
  );
}
