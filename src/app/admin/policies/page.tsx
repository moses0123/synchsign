"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button, Skeleton } from "@/components/ui";
import { Field, PageHeader, Section, Toggle, useAdminSettings, type AdminSettings } from "@/components/admin/kit";
import { cn } from "@/lib/utils";

export default function Policies() {
  const { settings, save, saving } = useAdminSettings();
  const [riskAlert, setRiskAlert] = useState(true);
  const [sg, setSg] = useState<AdminSettings["signing"] | null>(null);
  const [ac, setAc] = useState<AdminSettings["access"] | null>(null);
  const [domain, setDomain] = useState("");
  useEffect(() => { if (settings) { setSg(settings.signing); setAc(settings.access); setRiskAlert(settings.notifications.riskAlert); } }, [settings]);
  if (!sg || !ac) return <><PageHeader title="Signing & access" /><Skeleton className="h-96" /></>;

  const addDomain = () => {
    const v = domain.trim().toLowerCase().replace(/^@/, "");
    if (v && !ac.allowedDomains.includes(v)) setAc({ ...ac, allowedDomains: [...ac.allowedDomains, v] });
    setDomain("");
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Signing & access" body="Defaults and rules that apply to everyone in this workspace." />

      <Section title="Signing defaults" body="Applied to new envelopes. Senders can still change reminders and expiry per envelope."
        footer={<Button onClick={() => save({ signing: sg }, "Signing settings saved")} loading={saving}>Save signing settings</Button>}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Automatic reminders" hint="Every N days until signed">
            <select className="input" value={sg.defaultReminderDays ?? 0} onChange={(e) => setSg({ ...sg, defaultReminderDays: Number(e.target.value) || null })}>
              <option value={0}>Off</option>{[1, 2, 3, 5, 7, 14].map((n) => <option key={n} value={n}>Every {n} day{n > 1 ? "s" : ""}</option>)}
            </select>
          </Field>
          <Field label="Envelopes expire after" hint="Unsigned envelopes close automatically">
            <select className="input" value={sg.defaultExpiryDays ?? 0} onChange={(e) => setSg({ ...sg, defaultExpiryDays: Number(e.target.value) || null })}>
              <option value={0}>Never</option>{[7, 14, 30, 60, 90, 120].map((n) => <option key={n} value={n}>{n} days</option>)}
            </select>
          </Field>
          <Field label="Maximum PDF size" hint="Per upload, 1–50 MB">
            <div className="relative"><input className="input pr-12" type="number" min={1} max={50} value={sg.maxUploadMB} onChange={(e) => setSg({ ...sg, maxUploadMB: Math.min(50, Math.max(1, Number(e.target.value) || 1)) })} /><span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">MB</span></div>
          </Field>
        </div>
        <Toggle checked={sg.allowDecline} onChange={(v) => setSg({ ...sg, allowDecline: v })} label="Allow recipients to decline" description="When off, the “Decline to sign” option is hidden from signers." />
        <Field label="Electronic signature consent" hint="Shown to every signer before they open the document. Check the wording meets the e-signature rules where you operate.">
          <textarea className="input min-h-[90px]" value={sg.consentText} maxLength={1000} onChange={(e) => setSg({ ...sg, consentText: e.target.value })} />
        </Field>
      </Section>

      <Section title="Identity verification" body="Make signers prove they own the email address the document was sent to. They get a 6-digit code by email and must enter it before the document opens, so a forwarded link is useless to anyone else."
        footer={<Button onClick={() => save({ signing: { emailVerification: sg.emailVerification, emailVerificationDefault: sg.emailVerificationDefault } }, "Verification settings saved")} loading={saving}>Save verification settings</Button>}>
        <div className="grid gap-2 sm:grid-cols-3">
          {([["off", "Off", "Not available to senders"], ["optional", "Senders choose", "A switch per recipient when adding people"], ["required", "Always required", "Every signer and approver must verify"]] as const).map(([v, t, d]) => (
            <button key={v} type="button" onClick={() => setSg({ ...sg, emailVerification: v })}
              className={cn("rounded-lg border p-3 text-left transition-colors", sg.emailVerification === v ? "border-sky-500 bg-sky-500/5 ring-1 ring-sky-500" : "border-line hover:border-sky-300")}>
              <p className="text-sm font-semibold">{t}</p><p className="text-xs text-muted">{d}</p>
            </button>
          ))}
        </div>
        {sg.emailVerification === "optional" && (
          <Toggle checked={sg.emailVerificationDefault} onChange={(v) => setSg({ ...sg, emailVerificationDefault: v })} label="Switched on by default for new recipients" description="Senders can still turn it off for a recipient." />
        )}
        <p className="text-xs text-muted">Needs email delivery to be set up. You can give individual users a different setting in <a href="/admin/users" className="font-medium text-sky-700 dark:text-sky-400">Users</a>.</p>
      </Section>

      <Section title="Signing evidence" body="Every signature records the signer's IP address, device and browser, and gets a risk score. You can also capture where they were, using the GPS location from their phone or computer."
        footer={<Button onClick={() => save({ signing: { locationCapture: sg.locationCapture }, notifications: { riskAlert } }, "Evidence settings saved")} loading={saving}>Save evidence settings</Button>}>
        <span className="label">Location at the moment of signing</span>
        <div className="grid gap-2 sm:grid-cols-3">
          {([["off", "Don't ask", "Only IP-based location is recorded"], ["optional", "Ask", "Signers can decline — it's noted and adds to the risk score"], ["required", "Required", "Signers can't finish without sharing their location"]] as const).map(([v, t, d]) => (
            <button key={v} type="button" onClick={() => setSg({ ...sg, locationCapture: v })}
              className={cn("rounded-lg border p-3 text-left transition-colors", sg.locationCapture === v ? "border-sky-500 bg-sky-500/5 ring-1 ring-sky-500" : "border-line hover:border-sky-300")}>
              <p className="text-sm font-semibold">{t}</p><p className="text-xs text-muted">{d}</p>
            </button>
          ))}
        </div>
        {sg.locationCapture === "required" && <p className="flex items-start gap-2 text-xs text-muted"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />Some signers block location in their browser or use desktops without it. They&apos;ll see instructions, but may need help to finish.</p>}
        <Toggle checked={riskAlert} onChange={setRiskAlert} label="Email the sender about high-risk signatures" description="For example: signed through a VPN, on the same device as another signer, or GPS and internet location in different countries." />
      </Section>

      <Section title="Two-factor sign-in" body="Ask for a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) after the password. Users turn it on in Settings → Security."
        footer={<Button onClick={() => save({ access: { twoFactor: ac.twoFactor } }, "Two-factor policy saved")} loading={saving}>Save two-factor policy</Button>}>
        <div className="grid gap-2 sm:grid-cols-3">
          {([["optional", "Optional", "Each user decides for themselves"], ["admins", "Required for admins", "Admins can't open this portal without it"], ["everyone", "Required for everyone", "Users must set it up before sending documents"]] as const).map(([v, t, d]) => (
            <button key={v} type="button" onClick={() => setAc({ ...ac, twoFactor: v })}
              className={cn("rounded-lg border p-3 text-left transition-colors", ac.twoFactor === v ? "border-sky-500 bg-sky-500/5 ring-1 ring-sky-500" : "border-line hover:border-sky-300")}>
              <p className="text-sm font-semibold">{t}</p><p className="text-xs text-muted">{d}</p>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">Turn it on for your own account first. If someone loses their phone and recovery codes, reset their two-factor sign-in from <a href="/admin/users" className="font-medium text-sky-700 dark:text-sky-400">Users</a>.</p>
      </Section>

      <Section title="Who can create an account" body="Signers never need an account — this only controls who can send documents."
        footer={<Button onClick={() => save({ access: { registration: ac.registration, allowedDomains: ac.allowedDomains } }, "Access settings saved")} loading={saving}>Save access settings</Button>}>
        <div className="grid gap-2 sm:grid-cols-3">
          {([["open", "Anyone", "Public sign-up is open"], ["domains", "Approved domains", "Only emails at your company domains"], ["closed", "Invite only", "Admins create accounts in Users"]] as const).map(([v, t, d]) => (
            <button key={v} type="button" onClick={() => setAc({ ...ac, registration: v })}
              className={cn("rounded-lg border p-3 text-left transition-colors", ac.registration === v ? "border-sky-500 bg-sky-500/5 ring-1 ring-sky-500" : "border-line hover:border-sky-300")}>
              <p className="text-sm font-semibold">{t}</p><p className="text-xs text-muted">{d}</p>
            </button>
          ))}
        </div>
        {ac.registration === "domains" && (
          <div>
            <span className="label">Allowed email domains</span>
            <div className="flex flex-wrap gap-1.5">
              {ac.allowedDomains.map((d) => (
                <span key={d} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs font-medium">@{d}
                  <button onClick={() => setAc({ ...ac, allowedDomains: ac.allowedDomains.filter((x) => x !== d) })} aria-label={`Remove ${d}`}><X className="h-3 w-3" /></button>
                </span>
              ))}
            </div>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); addDomain(); }}>
              <input className="input" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="company.com" />
              <Button type="submit" variant="outline">Add</Button>
            </form>
          </div>
        )}
      </Section>
    </div>
  );
}
