import type { ObjectId } from "mongodb";

export type RecipientRole = "signer" | "approver" | "cc";
export type RecipientStatus = "pending" | "sent" | "viewed" | "signed" | "approved" | "declined";
export type EnvelopeStatus = "draft" | "sent" | "completed" | "declined" | "voided" | "expired";
export type FieldType = "signature" | "initials" | "date" | "name" | "email" | "text" | "checkbox" | "company" | "title";

export interface Recipient {
  id: string;
  name: string;
  email: string;
  phone?: string | null;          // WhatsApp number, international digits (260977123456)
  notify?: "email" | "whatsapp" | "both";
  role: RecipientRole;
  order: number;
  color: string;
  status: RecipientStatus;
  token: string;
  accessCode?: string | null;
  verifyEmail?: boolean;          // signer must confirm a one-time code sent to their email
  emailVerifiedAt?: Date | null;
  sentAt?: Date | null;
  viewedAt?: Date | null;
  completedAt?: Date | null;
  declineReason?: string | null;
  lastReminderAt?: Date | null;
  ip?: string | null;
  evidence?: SigningEvidence | null;
}

/* ── Evidence captured at the moment of signing ── */
export type GeoStatus = "captured" | "denied" | "unavailable" | "timeout" | "unsupported" | "off";

export interface GeoPoint {
  lat: number; lng: number; accuracy: number | null; // metres
  address?: string | null; countryCode?: string | null; country?: string | null;
  at: Date;
}

export interface DeviceInfo {
  browser: string; os: string; type: "desktop" | "mobile" | "tablet" | "unknown";
  ua: string;
  fingerprint: string;   // hash of stable browser traits
  deviceId: string | null; // random ID remembered by this browser
  timezone: string | null; language: string | null; screen: string | null; platform: string | null;
}

export interface IpLocation { country: string | null; region: string | null; city: string | null; timezone: string | null; lat: number | null; lng: number | null }

export interface RiskFlag { code: string; label: string; weight: number }
export interface RiskAssessment { score: number; level: "low" | "medium" | "high"; flags: RiskFlag[] }

export interface SigningEvidence {
  at: Date;
  ip: string;
  geoStatus: GeoStatus;
  geo: GeoPoint | null;
  ipLocation: IpLocation | null;
  device: DeviceInfo;
  newDevice: boolean;        // signer has used SyncSign before, but never on this device
  firstTimeSigner: boolean;
  secondsToSign: number | null; // from opening the document to finishing
  risk: RiskAssessment;
}

export interface Field {
  id: string;
  recipientId: string;
  type: FieldType;
  page: number;       // 0-based
  x: number; y: number; w: number; h: number; // fractions of page size (0..1), origin top-left
  required: boolean;
  label?: string;
  value?: string | null; // text / "true" / data:image/png;base64 for signatures
}

export interface PageSize { w: number; h: number }

export interface Envelope {
  _id: ObjectId;
  ownerId: ObjectId;
  ownerName: string;
  ownerEmail: string;
  title: string;
  message: string;
  status: EnvelopeStatus;
  signingOrder: "sequential" | "parallel";
  fileId: ObjectId;
  fileName: string;
  completedFileId?: ObjectId | null;
  certificateFileId?: ObjectId | null;
  certificateHash?: string | null;
  pages: PageSize[];
  recipients: Recipient[];
  fields: Field[];
  originalHash: string;
  completedHash?: string | null;
  completedPageHashes?: string[] | null; // per-page content fingerprints of the signed PDF
  expiresAt?: Date | null;
  reminderDays?: number | null;
  voidReason?: string | null;
  tags?: string[];
  createdAt: Date;
  updatedAt: Date;
  sentAt?: Date | null;
  completedAt?: Date | null;
}

export interface Template {
  _id: ObjectId;
  ownerId: ObjectId;
  name: string;
  description: string;
  fileId: ObjectId;
  fileName: string;
  pages: PageSize[];
  roles: { id: string; name: string; role: RecipientRole; order: number; color: string }[];
  fields: Field[];
  signingOrder: "sequential" | "parallel";
  message: string;
  uses: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface User {
  _id: ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  company?: string;
  title?: string;
  signature?: string | null; // data URL
  initials?: string | null;  // data URL
  role?: "admin" | "user";
  emailVerification?: "inherit" | "off" | "optional" | "required"; // admin override of the workspace policy
  disabled?: boolean;
  twoFactor?: TwoFactor | null;
  lastLoginAt?: Date;
  createdAt: Date;
}

export const RECIPIENT_COLORS = ["#0ea5e9", "#8b5cf6", "#f59e0b", "#10b981", "#ef4444", "#ec4899", "#14b8a6", "#6366f1"];

export interface TwoFactor {
  enabled: boolean;
  secretEnc: string;          // AES-GCM encrypted base32 secret
  recovery: string[];         // sha256 of unused recovery codes
  lastStep?: number;          // last accepted time step (blocks code replay)
  enabledAt?: Date;
  pendingEnc?: string | null; // secret being set up, not yet confirmed
}
