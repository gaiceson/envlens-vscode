import { describe, expect, it, vi } from "vitest";
import {
  applyLicenseVerification,
  buildLicenseVerifyBody,
  createEmptyLicenseState,
  describeLicenseState,
  evaluateGumroadResponse,
  isLicenseActive,
  licenseGraceUntil,
  normalizeLicenseKey,
  shouldReverify,
  verifyGumroadLicense,
  type LicenseRequest,
  type LicenseState
} from "../src/core/license";
import { OFFLINE_GRACE_MS, REVERIFY_INTERVAL_MS } from "../src/config";

const PRODUCT = "PRODUCT_ID_TEST==";
const NOW = Date.UTC(2026, 11, 21, 3, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

function activeResponse(overrides: Record<string, unknown> = {}) {
  return {
    success: true,
    purchase: {
      id: "purchase-1",
      product_id: PRODUCT,
      product_name: "EnvLens Pro",
      email: "buyer@example.com",
      refunded: false,
      disputed: false,
      chargebacked: false,
      ...overrides
    }
  };
}

describe("license — helpers", () => {
  it("normalizes keys", () => {
    expect(normalizeLicenseKey("  abcd-1234 ")).toBe("ABCD-1234");
    expect(normalizeLicenseKey(undefined)).toBe("");
  });

  it("builds the verify form body", () => {
    const body = buildLicenseVerifyBody("abcd-1234", PRODUCT);
    expect(body).toBe(`product_id=${encodeURIComponent(PRODUCT)}&license_key=ABCD-1234&increment_uses_count=false`);
  });

  it("creates an empty free state", () => {
    const s = createEmptyLicenseState();
    expect(s.status).toBe("free");
    expect(s.key).toBe("");
    expect(isLicenseActive(s, NOW)).toBe(false);
  });
});

describe("license — evaluateGumroadResponse", () => {
  it("activates on a valid purchase", () => {
    const r = evaluateGumroadResponse(activeResponse(), 200, NOW, PRODUCT);
    expect(r.outcome).toBe("active");
    expect(r.reason).toBe("none");
    expect(r.email).toBe("buyer@example.com");
    expect(r.purchaseId).toBe("purchase-1");
    expect(r.productName).toBe("EnvLens Pro");
  });

  it("rejects a key for a different product", () => {
    const r = evaluateGumroadResponse(activeResponse({ product_id: "other" }), 200, NOW, PRODUCT);
    expect(r.outcome).toBe("invalid_key");
    expect(r.reason).toBe("product_mismatch");
  });

  it("revokes refunded, disputed and chargebacked purchases immediately", () => {
    expect(evaluateGumroadResponse(activeResponse({ refunded: true }), 200, NOW, PRODUCT)).toMatchObject({ outcome: "revoked", reason: "refunded" });
    expect(evaluateGumroadResponse(activeResponse({ disputed: true }), 200, NOW, PRODUCT)).toMatchObject({ outcome: "revoked", reason: "disputed" });
    expect(evaluateGumroadResponse(activeResponse({ chargebacked: true }), 200, NOW, PRODUCT)).toMatchObject({ outcome: "revoked", reason: "chargebacked" });
  });

  it("revokes ended / failed / cancelled subscriptions (subscription fields)", () => {
    const past = new Date(NOW - DAY).toISOString();
    expect(evaluateGumroadResponse(activeResponse({ subscription_ended_at: past }), 200, NOW, PRODUCT).reason).toBe("subscription_ended");
    expect(evaluateGumroadResponse(activeResponse({ subscription_failed_at: past }), 200, NOW, PRODUCT).reason).toBe("subscription_failed");
    expect(evaluateGumroadResponse(activeResponse({ subscription_cancelled_at: past }), 200, NOW, PRODUCT).reason).toBe("subscription_cancelled");
  });

  it("keeps active when a subscription end date is in the future and reports endsAt", () => {
    const future = new Date(NOW + 10 * DAY).toISOString();
    const r = evaluateGumroadResponse(activeResponse({ subscription_ended_at: future }), 200, NOW, PRODUCT);
    expect(r.outcome).toBe("active");
    expect(r.endsAt).toBe(NOW + 10 * DAY);
  });

  it("treats 404 and 400 as invalid keys", () => {
    expect(evaluateGumroadResponse({ success: false, message: "That license does not exist for the provided product." }, 404, NOW, PRODUCT)).toMatchObject({
      outcome: "invalid_key",
      reason: "invalid_key"
    });
    expect(evaluateGumroadResponse({}, 400, NOW, PRODUCT).outcome).toBe("invalid_key");
  });

  it("treats 5xx and 429 as temporary server errors", () => {
    expect(evaluateGumroadResponse({ message: "oops" }, 500, NOW, PRODUCT)).toMatchObject({ outcome: "server_error", reason: "server_error", message: "oops" });
    expect(evaluateGumroadResponse({}, 429, NOW, PRODUCT).outcome).toBe("server_error");
  });

  it("treats network status 0 as network_error", () => {
    expect(evaluateGumroadResponse(undefined, 0, NOW, PRODUCT).outcome).toBe("network_error");
  });

  it("handles malformed payloads as invalid_response", () => {
    expect(evaluateGumroadResponse(null, 200, NOW, PRODUCT).outcome).toBe("invalid_response");
    expect(evaluateGumroadResponse({ success: true }, 200, NOW, PRODUCT).outcome).toBe("invalid_response");
    expect(evaluateGumroadResponse({}, 200, NOW, PRODUCT).outcome).toBe("invalid_response");
  });

  it("treats success=false with a message as invalid_key", () => {
    const r = evaluateGumroadResponse({ success: false, message: "That license does not exist for the provided product." }, 200, NOW, PRODUCT);
    expect(r.outcome).toBe("invalid_key");
  });
});

describe("license — verifyGumroadLicense (fetcher)", () => {
  it("sends the expected POST request and returns active", async () => {
    const fetcher = vi.fn(async (req: LicenseRequest) => {
      expect(req.url).toBe("https://api.gumroad.com/v2/licenses/verify");
      expect(req.method).toBe("POST");
      expect(req.body).toContain(`product_id=${encodeURIComponent(PRODUCT)}`);
      expect(req.body).toContain("license_key=ABCD-1234");
      expect(req.body).toContain("increment_uses_count=false");
      return { status: 200, json: activeResponse() };
    });
    const r = await verifyGumroadLicense(" abcd-1234 ", fetcher, NOW, { productId: PRODUCT });
    expect(r.outcome).toBe("active");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not call the network for an empty key", async () => {
    const fetcher = vi.fn();
    const r = await verifyGumroadLicense("   ", fetcher, NOW, { productId: PRODUCT });
    expect(r.outcome).toBe("missing_key");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("maps thrown network errors to network_error", async () => {
    const r = await verifyGumroadLicense("key", async () => {
      throw new Error("ECONNREFUSED");
    }, NOW, { productId: PRODUCT });
    expect(r.outcome).toBe("network_error");
  });

  it("parses text bodies when json is undefined", async () => {
    const r = await verifyGumroadLicense("key", async () => ({ status: 200, text: JSON.stringify(activeResponse()) }), NOW, { productId: PRODUCT });
    expect(r.outcome).toBe("active");
  });

  it("returns invalid_response for a 200 with no body", async () => {
    const r = await verifyGumroadLicense("key", async () => ({ status: 200 }), NOW, { productId: PRODUCT });
    expect(r.outcome).toBe("invalid_response");
  });
});

describe("license — applyLicenseVerification + 7-day offline grace", () => {
  async function activateAt(now: number): Promise<LicenseState> {
    const result = await verifyGumroadLicense("abcd-1234", async () => ({ status: 200, json: activeResponse() }), now, { productId: PRODUCT });
    return applyLicenseVerification(null, "abcd-1234", result, now);
  }

  it("activates on a successful verification", async () => {
    const state = await activateAt(NOW);
    expect(state.status).toBe("active");
    expect(state.key).toBe("ABCD-1234");
    expect(state.lastVerifiedAt).toBe(NOW);
    expect(state.offline).toBe(false);
    expect(isLicenseActive(state, NOW)).toBe(true);
    expect(isLicenseActive(state, NOW + 6 * DAY)).toBe(true);
  });

  it("keeps Pro active during the 7-day offline grace when Gumroad is unreachable", async () => {
    const state = await activateAt(NOW);
    const offline = await verifyGumroadLicense("ABCD-1234", async () => {
      throw new Error("offline");
    }, NOW + 2 * DAY, { productId: PRODUCT });
    const next = applyLicenseVerification(state, "ABCD-1234", offline, NOW + 2 * DAY);
    expect(next.status).toBe("active");
    expect(next.offline).toBe(true);
    expect(next.lastVerifiedAt).toBe(NOW);
    expect(isLicenseActive(next, NOW + 2 * DAY)).toBe(true);
    expect(licenseGraceUntil(next)).toBe(NOW + OFFLINE_GRACE_MS);
  });

  it("expires grace after exactly 7 days and locks Pro", async () => {
    const state = await activateAt(NOW);
    const offline = await verifyGumroadLicense("ABCD-1234", async () => ({ status: 503, json: {} }), NOW + 7 * DAY + 1, { productId: PRODUCT });
    const next = applyLicenseVerification(state, "ABCD-1234", offline, NOW + 7 * DAY + 1);
    expect(next.status).toBe("free");
    expect(next.reason).toBe("offline_grace_expired");
    expect(isLicenseActive(next, NOW + 7 * DAY + 1)).toBe(false);
  });

  it("does not grant grace to a different key", async () => {
    const state = await activateAt(NOW);
    const offline = { outcome: "network_error" as const, reason: "network_error" as const, checkedAt: NOW + DAY, email: "", purchaseId: "", productName: "", message: "", endsAt: null, httpStatus: 0 };
    const next = applyLicenseVerification(state, "OTHER-KEY", offline, NOW + DAY);
    expect(next.status).toBe("free");
    expect(isLicenseActive(next, NOW + DAY)).toBe(false);
  });

  it("revokes immediately on refund/dispute/chargeback (no grace)", async () => {
    const state = await activateAt(NOW);
    const refunded = await verifyGumroadLicense("ABCD-1234", async () => ({ status: 200, json: activeResponse({ refunded: true }) }), NOW + DAY, { productId: PRODUCT });
    const next = applyLicenseVerification(state, "ABCD-1234", refunded, NOW + DAY);
    expect(next.status).toBe("free");
    expect(next.reason).toBe("refunded");
    expect(isLicenseActive(next, NOW + DAY)).toBe(false);
  });

  it("locks immediately on an invalid key", async () => {
    const state = await activateAt(NOW);
    const invalid = await verifyGumroadLicense("BAD-KEY", async () => ({ status: 404, json: { success: false, message: "That license does not exist for the provided product." } }), NOW + DAY, { productId: PRODUCT });
    const next = applyLicenseVerification(state, "BAD-KEY", invalid, NOW + DAY);
    expect(next.status).toBe("free");
    expect(next.reason).toBe("invalid_key");
  });

  it("clears the offline flag after a successful re-verification", async () => {
    const state = await activateAt(NOW);
    const offline = await verifyGumroadLicense("ABCD-1234", async () => ({ status: 0 }), NOW + DAY, { productId: PRODUCT });
    const grace = applyLicenseVerification(state, "ABCD-1234", offline, NOW + DAY);
    expect(grace.offline).toBe(true);
    const online = await verifyGumroadLicense("ABCD-1234", async () => ({ status: 200, json: activeResponse() }), NOW + 2 * DAY, { productId: PRODUCT });
    const back = applyLicenseVerification(grace, "ABCD-1234", online, NOW + 2 * DAY);
    expect(back.status).toBe("active");
    expect(back.offline).toBe(false);
    expect(back.lastVerifiedAt).toBe(NOW + 2 * DAY);
  });

  it("resets state when the key is cleared", () => {
    const next = applyLicenseVerification(createEmptyLicenseState(), "", { outcome: "missing_key", reason: "missing_key", checkedAt: NOW, email: "", purchaseId: "", productName: "", message: "", endsAt: null, httpStatus: 0 }, NOW);
    expect(next.status).toBe("free");
    expect(next.key).toBe("");
  });
});

describe("license — reverify cadence and descriptions", () => {
  it("re-verifies at most once every 24 hours", () => {
    const state: LicenseState = { ...createEmptyLicenseState(), key: "KEY", status: "active", lastVerifiedAt: NOW, lastAttemptAt: NOW };
    expect(shouldReverify(state, NOW + REVERIFY_INTERVAL_MS - 1)).toBe(false);
    expect(shouldReverify(state, NOW + REVERIFY_INTERVAL_MS)).toBe(true);
  });

  it("does not re-verify when no key is stored", () => {
    expect(shouldReverify(null, NOW)).toBe(false);
    expect(shouldReverify(createEmptyLicenseState(), NOW)).toBe(false);
  });

  it("attempts immediately when a key exists without an attempt timestamp", () => {
    const state: LicenseState = { ...createEmptyLicenseState(), key: "KEY" };
    expect(shouldReverify(state, NOW)).toBe(true);
  });

  it("describes Free, Pro, offline grace and expired states", () => {
    expect(describeLicenseState(null, NOW)).toContain("Free");
    const active: LicenseState = { ...createEmptyLicenseState(), key: "KEY", status: "active", lastVerifiedAt: NOW, email: "buyer@example.com" };
    expect(describeLicenseState(active, NOW)).toContain("Pro active (buyer@example.com)");
    expect(describeLicenseState({ ...active, offline: true }, NOW + DAY)).toContain("offline grace until");
    expect(describeLicenseState({ ...active, reason: "offline_grace_expired" }, NOW + 8 * DAY)).toContain("offline grace expired");
    expect(describeLicenseState({ ...createEmptyLicenseState(), key: "K", reason: "invalid_key", message: "bad key" }, NOW)).toContain("bad key");
  });
});
