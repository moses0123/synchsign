"use client";
import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, KeyRound, Smartphone } from "lucide-react";
import { Button, api } from "../ui";

/** Second sign-in step: 6-digit authenticator code, or a recovery code. */
export function TwoFactorStep({ endpoint, ticket, onDone, onBack }: {
  endpoint: string; ticket: string;
  onDone: (r: { usedRecovery?: boolean; recoveryLeft?: number }) => void; onBack: () => void;
}) {
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!code.trim()) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ usedRecovery?: boolean; recoveryLeft?: number }>(endpoint, { method: "POST", json: { ticket, code: code.trim() } });
      onDone(r);
    } catch (err) {
      setError((err as Error).message); setCode(""); setBusy(false);
      if (/too long|password again/i.test((err as Error).message)) setTimeout(onBack, 1800);
    }
  }

  return (
    <motion.form initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} onSubmit={submit}>
      <span className="grid h-12 w-12 place-items-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
        {recovery ? <KeyRound className="h-6 w-6" /> : <Smartphone className="h-6 w-6" />}
      </span>
      <h2 className="mt-4 font-display text-xl font-semibold">{recovery ? "Use a recovery code" : "Two-factor sign-in"}</h2>
      <p className="mt-1 text-sm text-muted">{recovery ? "Enter one of the recovery codes you saved when you set up two-factor sign-in. Each code works once." : "Open your authenticator app and enter the 6-digit code for SyncSign."}</p>
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {recovery ? (
        <input autoFocus className="input mt-5 text-center font-mono tracking-wider" value={code} onChange={(e) => setCode(e.target.value)} placeholder="xxxx-xxxx-xxxx" autoComplete="off" spellCheck={false} aria-label="Recovery code" />
      ) : (
        <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); if (v.length === 6 && !busy) setTimeout(() => (document.getElementById("tf-submit") as HTMLButtonElement | null)?.click(), 60); }}
          className="input mt-5 text-center font-mono text-2xl tracking-[0.5em]" placeholder="••••••" aria-label="6-digit code" />
      )}
      <Button id="tf-submit" type="submit" size="lg" className="mt-4 w-full" loading={busy} disabled={recovery ? code.trim().length < 8 : code.length !== 6}>Verify</Button>
      <div className="mt-4 flex items-center justify-between text-sm">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 font-medium text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" />Back</button>
        <button type="button" onClick={() => { setRecovery(!recovery); setCode(""); setError(null); }} className="font-medium text-sky-700 hover:underline dark:text-sky-400">
          {recovery ? "Use authenticator app" : "Lost your phone? Use a recovery code"}
        </button>
      </div>
    </motion.form>
  );
}
