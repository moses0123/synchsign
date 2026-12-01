"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleCheck, CircleMinus, CircleX, Eye, EyeOff, Info, Plus, RefreshCw, Send, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button, Skeleton, api } from "@/components/ui";
import { Field, PageHeader, Section, Toggle, useAdminSettings, type AdminSettings, type WaKind, type WaMessage, type WaParam } from "@/components/admin/kit";
import { WA_KIND_INFO, WA_PARAMS, WA_PARAM_LABELS, WA_SAMPLE, countPlaceholders, previewText } from "@/lib/wa-shared";
import { cn, fmtDate, timeAgo } from "@/lib/utils";

const KINDS: WaKind[] = ["invite", "reminder", "completed", "verification"];

interface LogItem { _id: string; to: string; kind: string; campaignId: string; status: "sent" | "failed" | "skipped"; error?: string; response?: string; at: string }

export default function WhatsAppAdmin() {
  const { settings, save, saving } = useAdminSettings();
  const [conn, setConn] = useState<Omit<AdminSettings["whatsapp"], "messages"> | null>(null);
  const [msgs, setMsgs] = useState<Record<WaKind, WaMessage> | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (!settings) return;
    const { messages, ...c } = settings.whatsapp;
    setConn(c); setMsgs(messages); setApiKey("");
  }, [settings]);

  if (!conn || !msgs || !settings) return <><PageHeader title="WhatsApp" /><Skeleton className="h-96" /></>;

  const saveConnection = async () => {
    const ok = await save({ whatsapp: { endpoint: conn.endpoint, source: conn.source, countryCode: conn.countryCode, numberFormat: conn.numberFormat, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) } }, "Connection saved");
    if (ok) setApiKey("");
  };
  const toggleEnabled = async (v: boolean) => {
    setConn({ ...conn, enabled: v });
    const ok = await save({ whatsapp: { enabled: v, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) } }, v ? "WhatsApp messages are on" : "WhatsApp messages are off");
    if (!ok) setConn({ ...conn, enabled: !v }); else setApiKey("");
  };

  return (
    <div className="space-y-5">
      <PageHeader title="WhatsApp" body="Send signing links, reminders, completion notices and verification codes from your MarichiTalks WhatsApp number. Each message uses one approved template, launched as an API campaign." />

      <Section title="Connection" body="From MarichiTalks → Campaigns → your API campaign → Key & cURL."
        footer={<Button onClick={saveConnection} loading={saving}>Save connection</Button>}>
        <Toggle checked={conn.enabled} onChange={toggleEnabled} label="Send WhatsApp messages"
          description="Takes effect immediately. Recipients only get WhatsApp messages if the sender adds their number." />
        <Field label="API key" hint={conn.hasApiKey ? <>A key is saved (encrypted){conn.apiKeyHint ? <> — <span className="font-mono">{conn.apiKeyHint}</span></> : null}. Leave blank to keep it. <button type="button" className="font-medium text-rose-600" onClick={() => save({ whatsapp: { clearApiKey: true, enabled: false } }, "API key removed")}>Remove it</button></> : "Starts with wa_. It's stored encrypted and never shown again."}>
          <div className="relative">
            <input className="input pr-10 font-mono" type={showKey ? "text" : "password"} autoComplete="off" spellCheck={false}
              placeholder={conn.hasApiKey ? "•••••••• (saved)" : "wa_…"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
            <button type="button" onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-label="Show key">{showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
          </div>
        </Field>
        {conn.apiKeyUnreadable && <p className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">The saved key can&apos;t be read on this server because AUTH_SECRET is different from where it was saved. Paste the key again and save.</p>}
        <Field label="API address"><input className="input font-mono text-sm" value={conn.endpoint} onChange={(e) => setConn({ ...conn, endpoint: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Default country code" hint="Used when someone types 0977…"><div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">+</span><input className="input pl-7" inputMode="numeric" value={conn.countryCode} onChange={(e) => setConn({ ...conn, countryCode: e.target.value.replace(/\D/g, "").slice(0, 4) })} /></div></Field>
          <Field label="Number format sent to MarichiTalks" hint="Match what your campaigns accept">
            <select className="input" value={conn.numberFormat} onChange={(e) => setConn({ ...conn, numberFormat: e.target.value as "intl" | "plus" })}>
              <option value="intl">{conn.countryCode}977123456</option><option value="plus">+{conn.countryCode}977123456</option>
            </select>
          </Field>
          <Field label="Source label" hint="Sent as “source”"><input className="input" value={conn.source} onChange={(e) => setConn({ ...conn, source: e.target.value })} /></Field>
        </div>
      </Section>

      <Section title="Messages" body="Match each message to its campaign and tell SyncSign what goes into each {{1}}, {{2}}… of the approved template. Paste the template wording to see a preview."
        footer={<Button onClick={() => save({ whatsapp: { messages: msgs } }, "Messages saved")} loading={saving}>Save messages</Button>}>
        <div className="space-y-4">
          {KINDS.map((k) => <MessageEditor key={k} kind={k} m={msgs[k]} onChange={(m) => setMsgs({ ...msgs, [k]: m })} ready={conn.enabled && conn.hasApiKey}
            saveFirst={() => api("/api/admin/settings", { method: "PATCH", json: { whatsapp: { messages: msgs } } })} />)}
        </div>
      </Section>

      <WhatsAppLog />
    </div>
  );
}

function MessageEditor({ kind, m, onChange, ready, saveFirst }: { kind: WaKind; m: WaMessage; onChange: (m: WaMessage) => void; ready: boolean; saveFirst: () => Promise<unknown> }) {
  const info = WA_KIND_INFO[kind];
  const sample = m.params.map((p) => WA_SAMPLE[p]);
  const need = countPlaceholders(m.templateText);
  const mismatch = m.templateText.trim() && need !== m.params.length;
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const setParam = (i: number, p: WaParam) => onChange({ ...m, params: m.params.map((x, j) => (j === i ? p : x)) });

  async function test() {
    setSending(true);
    try {
      await saveFirst(); // the test uses saved settings, so save what's on screen first
      await api("/api/admin/whatsapp/test", { method: "POST", json: { kind, phone } }); toast.success(`Test sent to ${phone}. Check WhatsApp — it can take a few seconds.`); }
    catch (e) { toast.error((e as Error).message, { duration: 9000 }); }
    setSending(false);
  }

  return (
    <div className={cn("rounded-lg border p-4", m.enabled ? "border-line" : "border-dashed border-line opacity-80")}>
      <div className="flex items-start justify-between gap-4">
        <div><p className="text-sm font-semibold">{info.title}</p><p className="text-xs text-muted">{info.body}</p></div>
        <Toggle checked={m.enabled} onChange={(v) => onChange({ ...m, enabled: v })} label="" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <Field label="Campaign ID"><input className="input font-mono text-sm" value={m.campaignId} onChange={(e) => onChange({ ...m, campaignId: e.target.value.trim() })} placeholder={`marichisign_${kind}`} /></Field>
          <div>
            <span className="label">Template parameters</span>
            <div className="space-y-1.5">
              {m.params.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-12 shrink-0 font-mono text-xs text-muted">{`{{${i + 1}}}`}</span>
                  <select className="input !py-1.5 text-sm" value={p} onChange={(e) => setParam(i, e.target.value as WaParam)}>
                    {WA_PARAMS.map((x) => <option key={x} value={x}>{WA_PARAM_LABELS[x]}</option>)}
                  </select>
                  <button type="button" onClick={() => onChange({ ...m, params: m.params.filter((_, j) => j !== i) })} className="rounded-md p-1.5 text-muted hover:text-rose-600" aria-label={`Remove {{${i + 1}}}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              {!m.params.length && <p className="text-xs text-muted">No parameters — the template has fixed wording.</p>}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => onChange({ ...m, params: [...m.params, "blank"] })}><Plus className="h-4 w-4" />Add parameter</Button>
              {need > 0 && need !== m.params.length && (
                <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ ...m, params: Array.from({ length: need }, (_, i) => m.params[i] ?? "blank") })}><Wand2 className="h-4 w-4" />Match template ({need})</Button>
              )}
            </div>
          </div>
        </div>
        <div className="space-y-3">
          <Field label="Template wording (optional)" hint="Paste the approved message to check the parameters line up.">
            <textarea className="input min-h-[96px] text-sm" value={m.templateText} onChange={(e) => onChange({ ...m, templateText: e.target.value })} placeholder={"Hello {{1}},\n\n{{2}} has sent you…"} />
          </Field>
          {mismatch && <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />The wording uses {need} parameter{need === 1 ? "" : "s"} but {m.params.length} {m.params.length === 1 ? "is" : "are"} set. MarichiTalks may reject the message.</p>}
          <div className="rounded-lg bg-[#e7f8e9] p-3 text-[13px] leading-relaxed text-slate-800 dark:bg-emerald-950/40 dark:text-emerald-50">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Preview with sample values</p>
            {m.templateText.trim()
              ? <p className="whitespace-pre-line">{previewText(m.templateText, sample)}</p>
              : <ol className="space-y-0.5">{m.params.map((p, i) => <li key={i}><span className="font-mono text-xs text-emerald-700 dark:text-emerald-300">{`{{${i + 1}}}`}</span> {WA_SAMPLE[p] || <span className="italic text-muted">empty</span>}</li>)}</ol>}
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-center">
        <input className="input sm:max-w-[220px]" inputMode="tel" placeholder="Your WhatsApp number" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Button type="button" variant="outline" size="sm" onClick={test} loading={sending} disabled={!phone.trim() || !m.campaignId || !ready}><Send className="h-4 w-4" />Send test</Button>
        <span className="text-xs text-muted">{ready ? "Sending a test also saves your changes to all messages." : "Turn WhatsApp on and save the API key to test."}</span>
      </div>
    </div>
  );
}

function WhatsAppLog() {
  const [items, setItems] = useState<LogItem[] | null>(null);
  const [status, setStatus] = useState("all");
  const load = useCallback(() => api<{ items: LogItem[] }>(`/api/admin/whatsapp/log?status=${status}`).then((d) => setItems(d.items)).catch(() => setItems([])), [status]);
  useEffect(() => { load(); }, [load]);
  const counts = useMemo(() => ({ sent: items?.filter((i) => i.status === "sent").length ?? 0, failed: items?.filter((i) => i.status === "failed").length ?? 0 }), [items]);
  return (
    <Section title="WhatsApp log" body="Every message SyncSign tried to send, newest first, with MarichiTalks' answer.">
      <div className="flex flex-wrap items-center gap-2">
        {["all", "sent", "failed", "skipped"].map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={cn("rounded-full px-3 py-1 text-xs font-medium capitalize", status === s ? "bg-ink text-surface" : "bg-surface-2 text-muted hover:text-ink")}>{s}</button>
        ))}
        <span className="ml-auto text-xs text-muted">{status === "all" && items ? `${counts.sent} sent · ${counts.failed} failed` : ""}</span>
        <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh"><RefreshCw className="h-4 w-4" /></Button>
      </div>
      {!items ? <Skeleton className="h-24" /> : !items.length ? <p className="py-6 text-center text-sm text-muted">Nothing sent yet.</p> : (
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li key={i._id} className="flex gap-3 py-3">
              {i.status === "sent" ? <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /> : i.status === "failed" ? <CircleX className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" /> : <CircleMinus className="mt-0.5 h-5 w-5 shrink-0 text-muted" />}
              <div className="min-w-0 flex-1">
                <p className="text-sm"><span className="font-medium">+{i.to.replace(/^\+/, "")}</span> <span className="text-muted">· {i.kind === "test" ? "Test" : WA_KIND_INFO[i.kind as WaKind]?.title ?? i.kind} · <span className="font-mono text-xs">{i.campaignId}</span></span></p>
                {i.error && <p className="mt-0.5 break-words text-sm text-rose-600 dark:text-rose-400">{i.error}</p>}
                {i.status === "sent" && i.response && <p className="mt-0.5 truncate font-mono text-xs text-muted" title={i.response}>{i.response}</p>}
                <p className="mt-0.5 text-xs text-muted" title={fmtDate(i.at, true)}>{timeAgo(i.at)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
