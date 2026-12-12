import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_POLICIES,
  computeDispatchCutoffStatus,
  formatPolicyReturnText,
  normalizePolicies,
  policiesSettingsSchema,
  resolveZoneRates,
} from "../src/lib/policies.ts";

test("normalizePolicies fills missing and partial fields safely without undefined", () => {
  const empty = normalizePolicies(undefined);
  assert.deepEqual(empty, DEFAULT_POLICIES);

  const partial = normalizePolicies({
    delivery: {
      dhaka: { etaText: "2–3 business days" },
      dispatchCutoff: { enabled: true },
    },
    returns: { windowHours: 72 },
  });

  assert.equal(partial.delivery.dhaka.etaText, "2–3 business days");
  assert.equal(partial.delivery.outside.etaText, DEFAULT_POLICIES.delivery.outside.etaText);
  assert.equal(partial.delivery.dispatchCutoff.enabled, true);
  assert.equal(partial.delivery.dispatchCutoff.localTime, "16:00");
  assert.equal(partial.returns.windowHours, 72);
  assert.equal(partial.returns.summaryShort, DEFAULT_POLICIES.returns.summaryShort);
});

test("policiesSettingsSchema rejects invalid time, negative hours, and empty workingDays", () => {
  const badTime = structuredClone(DEFAULT_POLICIES);
  badTime.delivery.dispatchCutoff.localTime = "25:99";
  assert.equal(policiesSettingsSchema.safeParse(badTime).success, false);

  const badHours = structuredClone(DEFAULT_POLICIES);
  badHours.returns.windowHours = -5;
  assert.equal(policiesSettingsSchema.safeParse(badHours).success, false);

  const noDays = structuredClone(DEFAULT_POLICIES);
  noDays.delivery.dispatchCutoff.workingDays = [];
  assert.equal(policiesSettingsSchema.safeParse(noDays).success, false);

  assert.equal(policiesSettingsSchema.safeParse(DEFAULT_POLICIES).success, true);
});

test("computeDispatchCutoffStatus handles disabled, same-day Asia/Dhaka countdown, after-cutoff, and Friday", () => {
  assert.equal(
    computeDispatchCutoffStatus(
      new Date("2026-12-12T06:00:00Z"),
      DEFAULT_POLICIES.delivery.dispatchCutoff,
    ),
    null,
  );

  const enabledCfg = {
    ...DEFAULT_POLICIES.delivery.dispatchCutoff,
    enabled: true,
    localTime: "16:00",
    timezone: "Asia/Dhaka",
    workingDays: ["sat", "sun", "mon", "tue", "wed", "thu"] as const,
  };

  // Saturday 2026-12-12 08:30Z == 14:30 Asia/Dhaka => 1h 30m left until 16:00
  const sameDay = computeDispatchCutoffStatus(new Date("2026-12-12T08:30:00Z"), {
    ...enabledCfg,
    workingDays: [...enabledCfg.workingDays],
  });
  assert.deepEqual(sameDay, {
    kind: "same_day",
    hours: 1,
    minutes: 30,
    remainingText: "1h 30m",
  });

  // Saturday 2026-12-12 10:00Z == 16:00 Asia/Dhaka => at cutoff => next working day
  const atCutoff = computeDispatchCutoffStatus(new Date("2026-12-12T10:00:00Z"), {
    ...enabledCfg,
    workingDays: [...enabledCfg.workingDays],
  });
  assert.deepEqual(atCutoff, {
    kind: "next_working_day",
    text: "Orders placed now ship next working day",
  });

  // Friday 2026-12-11 06:00Z == 12:00 Asia/Dhaka => non-working day => next working day
  const friday = computeDispatchCutoffStatus(new Date("2026-12-11T06:00:00Z"), {
    ...enabledCfg,
    workingDays: [...enabledCfg.workingDays],
  });
  assert.deepEqual(friday, {
    kind: "next_working_day",
    text: "Orders placed now ship next working day",
  });
});

test("formatPolicyReturnText replaces placeholder and default 48h copy when windowHours changes", () => {
  assert.equal(
    formatPolicyReturnText(DEFAULT_POLICIES.returns.summaryShort, 72),
    "72-hour returns on damaged, defective, incorrect, or unused non-custom items",
  );
  assert.equal(
    formatPolicyReturnText("Request within {windowHours}h of delivery", 72),
    "Request within 72h of delivery",
  );
});

test("resolveZoneRates deduplicates zone names and avoids sitewide copy when thresholds differ", () => {
  const same = resolveZoneRates([
    {
      id: "1",
      name: "Inside Dhaka",
      districts: ["Dhaka"],
      fee_bdt: 70,
      free_threshold_bdt: 2500,
      sort_order: 0,
    },
    {
      id: "2",
      name: "Inside Dhaka",
      districts: ["Dhaka"],
      fee_bdt: 70,
      free_threshold_bdt: 2500,
      sort_order: 0,
    },
    {
      id: "3",
      name: "Outside Dhaka",
      districts: ["Other"],
      fee_bdt: 130,
      free_threshold_bdt: 2500,
      sort_order: 1,
    },
  ]);
  assert.equal(same.zones.length, 2);
  assert.equal(same.sameFreeThreshold, 2500);
  assert.equal(same.freeShippingCopy, "Free shipping on orders over ৳2,500");

  const split = resolveZoneRates([
    {
      id: "1",
      name: "Inside Dhaka",
      districts: ["Dhaka"],
      fee_bdt: 70,
      free_threshold_bdt: 2500,
      sort_order: 0,
    },
    {
      id: "3",
      name: "Outside Dhaka",
      districts: ["Other"],
      fee_bdt: 130,
      free_threshold_bdt: 3500,
      sort_order: 1,
    },
  ]);
  assert.equal(split.sameFreeThreshold, null);
  assert.equal(
    split.freeShippingCopy,
    "Free shipping: Inside Dhaka over ৳2,500 · Outside Dhaka over ৳3,500",
  );
});
