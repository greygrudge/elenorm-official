import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contactSubmissionSchema, normalizeBdPhone } from "../src/lib/contact.ts";

describe("normalizeBdPhone", () => {
  it("normalizes 01X and 8801X formats to +8801XXXXXXXXX", () => {
    assert.equal(normalizeBdPhone("01712-345678"), "+8801712345678");
    assert.equal(normalizeBdPhone("8801812 345 678"), "+8801812345678");
    assert.equal(normalizeBdPhone("+8801912345678"), "+8801912345678");
    assert.equal(normalizeBdPhone("   "), null);
    assert.equal(normalizeBdPhone(null), null);
  });

  it("rejects invalid BD phone numbers", () => {
    assert.throws(() => normalizeBdPhone("01234567890"));
    assert.throws(() => normalizeBdPhone("+15551234567"));
  });
});

describe("contactSubmissionSchema", () => {
  it("validates well-formed contact submissions and normalizes phone", () => {
    const parsed = contactSubmissionSchema.parse({
      name: "Mahathir Alif",
      email: "alif@example.com",
      phone: "01712345678",
      topic: "Order status",
      orderRef: "ELN-1006",
      message: "Checking when my order will dispatch from Dhaka.",
      companyWebsite: "",
      formStartedAt: Date.now() - 5000,
    });
    assert.equal(parsed.phone, "+8801712345678");
    assert.equal(parsed.orderRef, "ELN-1006");
  });

  it("rejects short messages and bad emails", () => {
    assert.throws(() =>
      contactSubmissionSchema.parse({
        name: "Test",
        email: "not-an-email",
        topic: "Sizing help",
        message: "Too short",
      }),
    );
  });
});
