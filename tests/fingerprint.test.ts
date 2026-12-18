import { describe, expect, it } from "vitest";
import { canonicaliseUrl, contentFingerprint } from "@/lib/jobs/fingerprint";

describe("canonicaliseUrl", () => {
  it("strips tracking parameters, fragments and www", () => {
    expect(canonicaliseUrl("http://www.Example.com/jobs/1/?utm_source=x&id=7#top")).toBe("https://example.com/jobs/1?id=7");
  });
  it("rejects non-web URLs", () => {
    expect(canonicaliseUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("contentFingerprint", () => {
  it("ignores case, punctuation and links", () => {
    expect(contentFingerprint(["HSE Engineer!", "Text https://a.b/c"])).toBe(contentFingerprint(["hse engineer", "text"]));
  });
});
