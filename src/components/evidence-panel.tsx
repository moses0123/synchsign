"use client";
import { ExternalLink, Fingerprint, Globe2, MapPin, MapPinOff, MonitorSmartphone, ShieldAlert, ShieldCheck, Timer } from "lucide-react";
import { Avatar } from "./ui";
import type { ClientRecipient } from "@/lib/client-types";
import type { SigningEvidence } from "@/lib/types";
import { cn, fmtDate } from "@/lib/utils";

const COUNTRY = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
const countryName = (c?: string | null) => { if (!c) return null; try { return COUNTRY?.of(c) ?? c; } catch { return c; } };

export function RiskBadge({ risk, className, onClick }: { risk: SigningEvidence["risk"]; className?: string; onClick?: () => void }) {
  const tone = risk.level === "high" ? "bg-rose-500/10 text-rose-700 dark:text-rose-300" : risk.level === "medium" ? "bg-amber-500/10 text-amber-700 dark:text-amber-300" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  const I = risk.level === "low" ? ShieldCheck : ShieldAlert;
  const label = `${risk.level[0]!.toUpperCase()}${risk.level.slice(1)} risk`;
  const cls = cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold", tone, onClick && "hover:opacity-80", className);
  return onClick
    ? <button type="button" onClick={onClick} className={cls} title={`Risk score ${risk.score}/100 — view evidence`}><I className="h-3 w-3" />{label}</button>
    : <span className={cls} title={`Risk score ${risk.score}/100`}><I className="h-3 w-3" />{label}</span>;
}

function MapEmbed({ lat, lng, accuracy }: { lat: number; lng: number; accuracy: number | null }) {
  // Zoom the box to roughly the accuracy circle (min ~300 m, max ~40 km)
  const metres = Math.min(40_000, Math.max(300, (accuracy ?? 500) * 3));
  const dLat = metres / 111_000, dLng = metres / (111_000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const bbox = [lng - dLng, lat - dLat, lng + dLng, lat + dLat].map((n) => n.toFixed(5)).join(",");
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <iframe title="Signing location map" loading="lazy" className="block h-48 w-full dark:[filter:invert(.9)_hue-rotate(180deg)_brightness(.95)]"
        src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`} />
    </div>
  );
}

function Row({ icon: I, label, children }: { icon: typeof MapPin; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-2.5">
      <I className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
        <div className="mt-0.5 text-sm">{children}</div>
      </div>
    </div>
  );
}

export function EvidencePanel({ recipients }: { recipients: ClientRecipient[] }) {
  const withEvidence = recipients.filter((r) => r.evidence);
  const pending = recipients.filter((r) => r.role !== "cc" && !r.evidence);

  if (!withEvidence.length) return (
    <div className="card grid place-items-center p-10 text-center">
      <Fingerprint className="h-8 w-8 text-muted" />
      <p className="mt-3 font-semibold">No signatures yet</p>
      <p className="mt-1 max-w-sm text-sm text-muted">When someone signs, their location, connection, device and a risk assessment appear here.</p>
    </div>
  );

  return (
    <div className="space-y-4">
      {withEvidence.map((r) => {
        const e = r.evidence!;
        const geo = e.geo;
        const ipLoc = e.ipLocation ? [e.ipLocation.city, e.ipLocation.region && e.ipLocation.region !== e.ipLocation.city && !/^[A-Z0-9]{1,3}$/i.test(e.ipLocation.region) ? e.ipLocation.region : null, countryName(e.ipLocation.country)].filter(Boolean).join(", ") : null;
        return (
          <div key={r.id} id={`evidence-${r.id}`} className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3.5">
              <Avatar name={r.name} color={r.color} size={32} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{r.name}</p>
                <p className="truncate text-xs text-muted">{r.status === "approved" ? "Approved" : "Signed"} {fmtDate(e.at, true)}</p>
              </div>
              <div className="text-right">
                <RiskBadge risk={e.risk} className="!text-xs" />
                <p className="mt-0.5 text-[11px] text-muted">Score {e.risk.score}/100</p>
              </div>
            </div>

            {e.risk.flags.length > 0 && (
              <ul className={cn("space-y-1 border-b border-line px-5 py-3 text-sm", e.risk.level === "high" ? "bg-rose-500/[.04]" : "bg-amber-500/[.04]")}>
                {e.risk.flags.map((f) => (
                  <li key={f.code} className="flex items-start gap-2"><ShieldAlert className={cn("mt-0.5 h-4 w-4 shrink-0", f.weight >= 25 ? "text-rose-500" : "text-amber-500")} /><span>{f.label}</span></li>
                ))}
              </ul>
            )}

            <div className="grid gap-x-6 px-5 py-2 md:grid-cols-2">
              <div className="divide-y divide-line">
                <Row icon={geo ? MapPin : MapPinOff} label="Location at signing">
                  {geo ? (
                    <>
                      <p>{geo.address ?? "Address unavailable"}</p>
                      <p className="text-xs text-muted">{geo.lat.toFixed(5)}, {geo.lng.toFixed(5)}{geo.accuracy != null ? ` · accurate to ±${geo.accuracy >= 1000 ? `${(geo.accuracy / 1000).toFixed(1)} km` : `${geo.accuracy} m`}` : ""}</p>
                      <a href={`https://www.google.com/maps?q=${geo.lat},${geo.lng}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline dark:text-sky-400">Open in Google Maps<ExternalLink className="h-3 w-3" /></a>
                    </>
                  ) : <p className="text-muted">{e.geoStatus === "off" ? "Not requested (turned off in admin settings)" : e.geoStatus === "denied" ? "Signer declined to share their location" : "Location wasn't available on this device"}</p>}
                </Row>
                <Row icon={Globe2} label="Internet connection">
                  <p className="font-mono text-[13px]">{e.ip}</p>
                  <p className="text-xs text-muted">{ipLoc ?? "Location of IP unknown"}{e.ipLocation?.timezone ? ` · ${e.ipLocation.timezone}` : ""}</p>
                </Row>
                <Row icon={MonitorSmartphone} label="Device">
                  <p>{e.device.browser} on {e.device.os}<span className="text-muted"> · {e.device.type}</span></p>
                  <p className="text-xs text-muted">{[e.device.screen, e.device.timezone, e.device.language].filter(Boolean).join(" · ")}</p>
                  <p className="mt-1 flex flex-wrap gap-1">
                    {e.firstTimeSigner ? <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-muted">First signature on SyncSign</span>
                      : e.newDevice ? <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">New device for this signer</span>
                      : <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">Known device</span>}
                  </p>
                </Row>
                <Row icon={Fingerprint} label="Device fingerprint">
                  <p className="break-all font-mono text-xs">{e.device.fingerprint}</p>
                  {e.device.deviceId && <p className="break-all font-mono text-[11px] text-muted">ID {e.device.deviceId}</p>}
                </Row>
                {e.secondsToSign != null && (
                  <Row icon={Timer} label="Time to complete">
                    <p>{e.secondsToSign < 90 ? `${e.secondsToSign} seconds` : e.secondsToSign < 5400 ? `${Math.round(e.secondsToSign / 60)} minutes` : `${Math.round(e.secondsToSign / 3600)} hours`} after opening</p>
                  </Row>
                )}
              </div>
              <div className="py-3">
                {geo ? <MapEmbed lat={geo.lat} lng={geo.lng} accuracy={geo.accuracy} />
                  : <div className="grid h-48 place-items-center rounded-lg border border-dashed border-line text-sm text-muted"><span className="flex items-center gap-2"><MapPinOff className="h-4 w-4" />No GPS location</span></div>}
              </div>
            </div>
          </div>
        );
      })}
      {pending.length > 0 && <p className="text-center text-xs text-muted">Waiting on {pending.map((r) => r.name).join(", ")} — evidence is captured when they sign.</p>}
    </div>
  );
}
