/* WhatsApp helpers safe to use in the browser (admin page previews). */
import type { WaKind, WaParam } from "./settings";

export const WA_PARAMS: WaParam[] = ["recipientName", "recipientFirstName", "senderName", "orgName", "title", "action", "link", "code", "minutes", "blank"];

export const WA_PARAM_LABELS: Record<WaParam, string> = {
  recipientName: "Recipient's full name", recipientFirstName: "Recipient's first name", senderName: "Sender's name",
  orgName: "Organisation name", title: "Document title", action: "Action (sign / approve)", link: "Signing link",
  code: "Verification code", minutes: "Code expiry (minutes)", blank: "Leave empty",
};

export const WA_SAMPLE: Record<WaParam, string> = {
  recipientName: "Chanda Mwila", recipientFirstName: "Chanda", senderName: "Moses Mwale", orgName: "Marichi Solutions",
  title: "Employment Offer", action: "sign", link: "https://synchsign.vercel.app/sign/3f9a…", code: "482913", minutes: "10", blank: "",
};

export const WA_KIND_INFO: Record<WaKind, { title: string; body: string }> = {
  invite: { title: "Invitation — it's your turn", body: "Sent when it's a recipient's turn to sign or approve, with their personal link." },
  reminder: { title: "Reminder", body: "Automatic reminders and the Remind button on an envelope." },
  completed: { title: "Completed", body: "Sent to every recipient when the last person signs, with the download link." },
  verification: { title: "Verification code", body: "The 6-digit code signers can request on WhatsApp instead of email (Authentication template)." },
};

/** Fill "Hello {{1}}" with values for a preview */
export function previewText(text: string, params: string[]) {
  return text.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => params[Number(n) - 1] ?? `{{${n}}}`);
}

/** How many {{n}} placeholders a template uses */
export function countPlaceholders(text: string) {
  return Array.from(text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)).reduce((m, x) => Math.max(m, Number(x[1])), 0);
}
