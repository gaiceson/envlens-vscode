/**
 * Gumroad license verification + 7-day offline grace cache.
 *
 * Pure logic (no VS Code imports) so it can be unit tested exhaustively.
 * The extension wires a Node https fetcher into `LicenseFetcher`.
 */

import {
  GUMROAD_PRODUCT_ID,
  GUMROAD_VERIFY_URL,
  OFFLINE_GRACE_MS,
  REVERIFY_INTERVAL_MS
} from "../config";

export type LicenseStatus = "free" | "active";

export type LicenseReason =
  | "none"
  | "missing_key"
  | "invalid_key"
  | "product_mismatch"
  | "refunded"
  | "disputed"
  | "chargebacked"
  | "subscription_ended"
  | "subscription_failed"
  | "subscription_cancelled"
  | "network_error"
  | "server_error"
  | "invalid_response"
  | "offline_grace_expired";

export interface LicenseState {
  key: string;
  status: LicenseStatus;
  /** Epoch ms of the last successful verification (or 0). */
  lastVerifiedAt: number;
  /** Epoch ms of the last verification attempt (success or failure). */
  lastAttemptAt: number;
  email: string;
  purchaseId: string;
  productName: string;
  reason: LicenseReason;
  message: string;
  /** True while a network failure is being covered by the offline grace cache. */
  offline: boolean;
}

export interface LicenseHttpResponse {
  status: number;
  text?: string;
  json?: unknown;
}

export interface LicenseRequest {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
}

export type LicenseFetcher = (request: LicenseRequest) => Promise<LicenseHttpResponse>;

export type LicenseOutcome =
  | "active"
  | "missing_key"
  | "invalid_key"
  | "revoked"
  | "network_error"
  | "server_error"
  | "invalid_response";

export interface LicenseVerificationResult {
  outcome: LicenseOutcome;
  reason: LicenseReason;
  checkedAt: number;
  email: string;
  purchaseId: string;
  productName: string;
  message: string;
  endsAt: number | null;
  httpStatus: number;
}

export const LICENSE_MESSAGES: Record<LicenseReason, string> = {
  none: "Pro is active.",
  missing_key: "Enter your Gumroad license key to activate EnvLens Pro.",
  invalid_key:
    "That license key was not recognized for EnvLens Pro. Check the key on your Gumroad receipt and try again.",
  product_mismatch: "That license key belongs to a different product.",
  refunded: "This purchase was refunded, so Pro is no longer active.",
  disputed: "This purchase is under dispute, so Pro is locked.",
  chargebacked: "This purchase was charged back, so Pro is locked.",
  subscription_ended: "This membership has ended, so Pro is locked.",
  subscription_failed: "This membership could not be renewed, so Pro is locked.",
  subscription_cancelled: "This membership has been cancelled, so Pro is locked.",
  network_error:
    "Could not reach Gumroad to verify the license. Check your connection and try again.",
  server_error: "Gumroad could not verify the license right now. Try again in a moment.",
  invalid_response: "Gumroad returned an unexpected response. Try again in a moment.",
  offline_grace_expired:
    "Gumroad could not be reached for more than 7 days. Connect to the internet and verify again."
};

export function createEmptyLicenseState(): LicenseState {
  return {
    key: "",
    status: "free",
    lastVerifiedAt: 0,
    lastAttemptAt: 0,
    email: "",
    purchaseId: "",
    productName: "",
    reason: "missing_key",
    message: LICENSE_MESSAGES.missing_key,
    offline: false
  };
}

export function normalizeLicenseKey(key: unknown): string {
  return String(key ?? "").trim().toUpperCase();
}

export function buildLicenseVerifyBody(key: string, productId: string): string {
  return [
    `product_id=${encodeURIComponent(productId)}`,
    `license_key=${encodeURIComponent(normalizeLicenseKey(key))}`,
    "increment_uses_count=false"
  ].join("&");
}

function parseTime(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    // Heuristic: values below 1e12 are probably seconds.
    return value < 1e12 ? value * 1000 : value;
  }
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function toResult(
  outcome: LicenseOutcome,
  reason: LicenseReason,
  now: number,
  httpStatus: number,
  extra: Partial<LicenseVerificationResult> = {}
): LicenseVerificationResult {
  return {
    outcome,
    reason,
    checkedAt: now,
    email: "",
    purchaseId: "",
    productName: "",
    message: LICENSE_MESSAGES[reason],
    endsAt: null,
    httpStatus,
    ...extra
  };
}

/**
 * Evaluates a Gumroad `/v2/licenses/verify` response.
 * - success + no refund/dispute/chargeback/ended subscription => active
 * - success + revocation flag => revoked (definitive)
 * - 404 / success=false => invalid_key (definitive)
 * - 5xx / 429 => server_error (temporary; offline grace may apply)
 */
export function evaluateGumroadResponse(
  data: unknown,
  httpStatus: number,
  now: number,
  expectedProductId: string = GUMROAD_PRODUCT_ID
): LicenseVerificationResult {
  if (httpStatus === 0) {
    return toResult("network_error", "network_error", now, 0);
  }
  if (httpStatus >= 500 || httpStatus === 429) {
    const extra: Partial<LicenseVerificationResult> = {};
    if (data && typeof data === "object") {
      const message = (data as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) extra.message = message.trim();
    }
    return toResult("server_error", "server_error", now, httpStatus, extra);
  }
  if (httpStatus === 404) {
    const message =
      data && typeof data === "object" && typeof (data as { message?: unknown }).message === "string"
        ? String((data as { message?: unknown }).message)
        : "";
    return toResult("invalid_key", "invalid_key", now, httpStatus, message ? { message } : {});
  }
  if (httpStatus >= 400) {
    // 400/422 from Gumroad means the key or product id did not verify.
    return toResult("invalid_key", "invalid_key", now, httpStatus);
  }
  if (!data || typeof data !== "object") {
    return toResult("invalid_response", "invalid_response", now, httpStatus);
  }

  const payload = data as {
    success?: unknown;
    message?: unknown;
    purchase?: Record<string, unknown>;
  };

  if (payload.success !== true) {
    if (typeof payload.message === "string" && payload.message.trim().toLowerCase().includes("does not exist")) {
      return toResult("invalid_key", "invalid_key", now, httpStatus);
    }
    if (payload.message !== undefined) {
      return toResult("invalid_key", "invalid_key", now, httpStatus, {
        message: String(payload.message)
      });
    }
    return toResult("invalid_response", "invalid_response", now, httpStatus);
  }

  const purchase = payload.purchase;
  if (!purchase || typeof purchase !== "object") {
    return toResult("invalid_response", "invalid_response", now, httpStatus);
  }

  const purchaseProductId = typeof purchase.product_id === "string" ? purchase.product_id.trim() : "";
  if (expectedProductId && purchaseProductId && purchaseProductId !== expectedProductId) {
    return toResult("invalid_key", "product_mismatch", now, httpStatus);
  }

  const baseExtra: Partial<LicenseVerificationResult> = {
    email: typeof purchase.email === "string" ? purchase.email.trim() : "",
    purchaseId: purchase.id !== undefined && purchase.id !== null ? String(purchase.id) : "",
    productName: typeof purchase.product_name === "string" ? purchase.product_name.trim() : ""
  };

  if (
    purchase.refunded === true ||
    (purchase.refunded && typeof purchase.refunded === "string" && purchase.refunded !== "false")
  ) {
    return toResult("revoked", "refunded", now, httpStatus, baseExtra);
  }
  if (purchase.disputed === true) {
    return toResult("revoked", "disputed", now, httpStatus, baseExtra);
  }
  if (purchase.chargebacked === true) {
    return toResult("revoked", "chargebacked", now, httpStatus, baseExtra);
  }

  const endedAt = parseTime(purchase.subscription_ended_at);
  if (endedAt !== null && endedAt <= now) {
    return toResult("revoked", "subscription_ended", now, httpStatus, baseExtra);
  }
  const failedAt = parseTime(purchase.subscription_failed_at);
  if (failedAt !== null && failedAt <= now) {
    return toResult("revoked", "subscription_failed", now, httpStatus, baseExtra);
  }
  const cancelledAt = parseTime(purchase.subscription_cancelled_at);
  if (cancelledAt !== null && cancelledAt <= now) {
    return toResult("revoked", "subscription_cancelled", now, httpStatus, baseExtra);
  }

  const futureEnd =
    [endedAt, cancelledAt]
      .filter((value): value is number => value !== null && value > now)
      .sort((a, b) => a - b)[0] ?? null;

  return toResult("active", "none", now, httpStatus, {
    ...baseExtra,
    endsAt: futureEnd
  });
}

/** Calls Gumroad's license verification API through the provided fetcher. */
export async function verifyGumroadLicense(
  key: string,
  fetcher: LicenseFetcher,
  now: number,
  options: {
    productId?: string;
    verifyUrl?: string;
  } = {}
): Promise<LicenseVerificationResult> {
  const normalizedKey = normalizeLicenseKey(key);
  if (!normalizedKey) {
    return toResult("missing_key", "missing_key", now, 0);
  }
  const productId = options.productId ?? GUMROAD_PRODUCT_ID;
  const verifyUrl = options.verifyUrl ?? GUMROAD_VERIFY_URL;
  const request: LicenseRequest = {
    url: verifyUrl,
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: buildLicenseVerifyBody(normalizedKey, productId)
  };

  let response: LicenseHttpResponse;
  try {
    response = await fetcher(request);
  } catch {
    return toResult("network_error", "network_error", now, 0);
  }

  if (!response || typeof response.status !== "number" || response.status === 0) {
    return toResult("network_error", "network_error", now, 0);
  }

  let data: unknown = response.json;
  if (data === undefined && typeof response.text === "string" && response.text.trim()) {
    try {
      data = JSON.parse(response.text);
    } catch {
      data = undefined;
    }
  }

  if (response.status >= 500 || response.status === 429) {
    return evaluateGumroadResponse(data, response.status, now, productId);
  }
  if (response.status === 200 && data === undefined) {
    return toResult("invalid_response", "invalid_response", now, response.status);
  }
  return evaluateGumroadResponse(data, response.status, now, productId);
}

/**
 * Applies a verification result to the stored license state.
 *
 * Offline grace: if Gumroad cannot be reached (network / server error) and the SAME key
 * was previously verified active within the last 7 days, Pro stays active.
 * A definitive invalid/revoked response locks Pro immediately.
 */
export function applyLicenseVerification(
  previous: LicenseState | null | undefined,
  key: string,
  result: LicenseVerificationResult,
  now: number
): LicenseState {
  const prev = previous ?? createEmptyLicenseState();
  const normalizedKey = normalizeLicenseKey(key);

  if (!normalizedKey) {
    return {
      ...createEmptyLicenseState(),
      lastAttemptAt: now
    };
  }

  if (result.outcome === "active") {
    return {
      key: normalizedKey,
      status: "active",
      lastVerifiedAt: result.checkedAt || now,
      lastAttemptAt: now,
      email: result.email || prev.email || "",
      purchaseId: result.purchaseId || prev.purchaseId || "",
      productName: result.productName || prev.productName || "",
      reason: "none",
      message: LICENSE_MESSAGES.none,
      offline: false
    };
  }

  const sameKey = prev.key === normalizedKey;

  if (result.outcome === "network_error" || result.outcome === "server_error") {
    const withinGrace =
      sameKey &&
      prev.status === "active" &&
      prev.lastVerifiedAt > 0 &&
      now - prev.lastVerifiedAt <= OFFLINE_GRACE_MS;

    if (withinGrace) {
      return {
        ...prev,
        key: normalizedKey,
        status: "active",
        lastAttemptAt: now,
        offline: true,
        reason: result.reason,
        message:
          result.outcome === "network_error"
            ? "Could not reach Gumroad. Pro stays active during the 7-day offline grace period."
            : "Gumroad could not verify the license right now. Pro stays active during the 7-day offline grace period."
      };
    }

    const expiredGrace =
      sameKey && prev.status === "active" && prev.lastVerifiedAt > 0 && now - prev.lastVerifiedAt > OFFLINE_GRACE_MS;

    return {
      key: normalizedKey,
      status: "free",
      lastVerifiedAt: sameKey ? prev.lastVerifiedAt : 0,
      lastAttemptAt: now,
      email: "",
      purchaseId: "",
      productName: "",
      offline: false,
      reason: expiredGrace ? "offline_grace_expired" : result.reason,
      message: expiredGrace ? LICENSE_MESSAGES.offline_grace_expired : result.message
    };
  }

  // Definitive non-active outcomes: missing_key, invalid_key, revoked, invalid_response.
  return {
    key: normalizedKey,
    status: "free",
    lastVerifiedAt: sameKey ? prev.lastVerifiedAt : 0,
    lastAttemptAt: now,
    email: "",
    purchaseId: "",
    productName: "",
    offline: false,
    reason: result.reason,
    message: result.message
  };
}

/** True when Pro features are unlocked now (including 7-day offline grace). */
export function isLicenseActive(state: LicenseState | null | undefined, now: number): boolean {
  if (!state || state.status !== "active") return false;
  if (!state.lastVerifiedAt || state.lastVerifiedAt <= 0) return false;
  return now - state.lastVerifiedAt <= OFFLINE_GRACE_MS;
}

/** Returns the ms timestamp when the offline grace cache expires. */
export function licenseGraceUntil(state: LicenseState): number {
  if (!state.lastVerifiedAt) return 0;
  return state.lastVerifiedAt + OFFLINE_GRACE_MS;
}

/** Whether an automatic verification attempt is due. */
export function shouldReverify(
  state: LicenseState | null | undefined,
  now: number,
  intervalMs: number = REVERIFY_INTERVAL_MS
): boolean {
  if (!state) return false;
  if (!normalizeLicenseKey(state.key)) return false;
  if (!state.lastAttemptAt) return true;
  return now - state.lastAttemptAt >= intervalMs;
}

export function describeLicenseState(state: LicenseState | null | undefined, now: number): string {
  if (!state || !normalizeLicenseKey(state.key)) {
    return "Free — no license key saved.";
  }
  if (isLicenseActive(state, now)) {
    const who = state.email ? ` (${state.email})` : "";
    if (state.offline) {
      const until = new Date(licenseGraceUntil(state)).toISOString().slice(0, 10);
      return `Pro active — offline grace until ${until}. Reconnect to verify.`;
    }
    return `Pro active${who}. Lifetime license.`;
  }
  if (state.status === "active") {
    return `Free — offline grace expired. ${LICENSE_MESSAGES.offline_grace_expired}`;
  }
  return `Free — ${state.message || LICENSE_MESSAGES[state.reason] || LICENSE_MESSAGES.invalid_key}`;
}
