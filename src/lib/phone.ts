/* Phone helpers shared by the browser and the server. Numbers are stored as international digits, e.g. 260977123456. */

/** Turn what someone typed ("0977 123 456", "+260 97 712 3456", "00260…") into international digits, or null if it can't be a phone number. */
export function normalizePhone(input: string | null | undefined, countryCode = "260"): string | null {
  if (!input) return null;
  const raw = input.trim();
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1).replace(/\D/g, "");
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = countryCode + d.slice(1);
  else if (d.length <= 9) d = countryCode + d;
  d = d.replace(/\D/g, "");
  return d.length >= 10 && d.length <= 15 ? d : null;
}

/** How MarichiTalks (or another provider) wants the destination written. */
export function formatDestination(digits: string, format: "intl" | "plus") {
  return format === "plus" ? `+${digits}` : digits;
}

/** +260 977 123 456 — readable display */
export function prettyPhone(digits?: string | null) {
  if (!digits) return "";
  const m = digits.match(/^(260|27|263|265|255|254|256|234|233|1|44|91)(\d+)$/);
  const [cc, rest] = m ? [m[1]!, m[2]!] : [digits.slice(0, 3), digits.slice(3)];
  return `+${cc} ${rest.replace(/(\d{3})(?=\d{3,})/g, "$1 ")}`.trim();
}

/** +260 ••• ••• 456 — for showing a signer where the code went */
export function maskPhone(digits?: string | null) {
  if (!digits) return "";
  return `+${digits.slice(0, 3)} ••• ••• ${digits.slice(-3)}`;
}
