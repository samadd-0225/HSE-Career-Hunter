import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptToken, encryptToken } from "@/lib/gmail/crypto";
import { buildMimeMessage, encodeHeader, isPlainEmail } from "@/lib/gmail/mime";
import { buildAuthUrl, GMAIL_COMPOSE_SCOPE, googleConfig, hasComposeScope } from "@/lib/gmail/oauth";
import { newState, stateMatches } from "@/app/api/gmail/state";

const SECRET = "x".repeat(40);
let saved: NodeJS.ProcessEnv;
beforeEach(() => {
  saved = { ...process.env };
  process.env.NEON_AUTH_COOKIE_SECRET = SECRET;
  delete process.env.TOKEN_ENCRYPTION_KEY;
  delete process.env.ALLOW_SOURCE_BASE_URL_OVERRIDE;
});
afterEach(() => {
  process.env = saved;
});

describe("token encryption", () => {
  it("round-trips and never stores the plain token", () => {
    const enc = encryptToken("1//refresh-token-value");
    expect(enc.startsWith("v1.")).toBe(true);
    expect(enc).not.toContain("refresh-token-value");
    expect(decryptToken(enc)).toBe("1//refresh-token-value");
  });
  it("uses a fresh IV each time", () => {
    expect(encryptToken("same")).not.toBe(encryptToken("same"));
  });
  it("rejects tampered data", () => {
    const parts = encryptToken("abc").split(".");
    parts[3] = Buffer.from("zzz").toString("base64url");
    expect(() => decryptToken(parts.join("."))).toThrow();
  });
  it("fails with a different key", () => {
    const enc = encryptToken("abc");
    process.env.TOKEN_ENCRYPTION_KEY = "y".repeat(40);
    expect(() => decryptToken(enc)).toThrow();
  });
  it("refuses a short secret", () => {
    process.env.NEON_AUTH_COOKIE_SECRET = "short";
    expect(() => encryptToken("abc")).toThrow(/32/);
  });
});

describe("MIME message", () => {
  const decodeParts = (mime: string) => mime.split("\r\n");
  it("builds a plain message with UTF-8 base64 body and CRLF", () => {
    const m = buildMimeMessage({ to: "hr@example.com", subject: "HSE Officer application", body: "Dear team,\nPortfolio: https://abdul-samad-ehs-portfolio.vercel.app/" });
    expect(m).toContain("To: hr@example.com\r\n");
    expect(m).toContain("Subject: HSE Officer application\r\n");
    expect(m).toContain("MIME-Version: 1.0\r\n");
    const b64 = m.split("\r\n\r\n")[1].replace(/\r\n/g, "");
    expect(Buffer.from(b64, "base64").toString("utf8")).toBe("Dear team,\r\nPortfolio: https://abdul-samad-ehs-portfolio.vercel.app/");
  });
  it("omits To when there is no recipient", () => {
    expect(buildMimeMessage({ to: null, subject: "s", body: "b" })).not.toMatch(/^To:/m);
  });
  it("blocks header injection in subject and recipient", () => {
    const m = buildMimeMessage({ to: null, subject: "Hi\r\nBcc: evil@example.com", body: "b" });
    expect(m).not.toMatch(/^Bcc:/m);
    expect(() => buildMimeMessage({ to: "a@example.com\r\nBcc: evil@example.com", subject: "s", body: "b" })).toThrow();
  });
  it("encodes non-ASCII subjects (RFC 2047)", () => {
    expect(encodeHeader("Ingénieur HSE")).toBe(`=?UTF-8?B?${Buffer.from("Ingénieur HSE").toString("base64")}?=`);
  });
  it("attaches the CV as multipart/mixed with base64 lines of 76", () => {
    const bytes = new Uint8Array(500).map((_, i) => i % 256);
    const m = buildMimeMessage({ to: "hr@example.com", subject: "s", body: "b", attachment: { filename: "CV – Sam.pdf", contentType: "application/pdf", bytes } });
    const boundary = /boundary="([^"]+)"/.exec(m)![1];
    expect(m).toContain(`--${boundary}--`);
    expect(m).toContain("Content-Type: application/pdf");
    expect(m).toContain("filename*=UTF-8''CV%20%E2%80%93%20Sam.pdf");
    const lines = decodeParts(m);
    const start = lines.indexOf("Content-Transfer-Encoding: base64", lines.findIndex((l) => l.startsWith("Content-Disposition"))) + 2;
    const end = lines.indexOf(`--${boundary}--`);
    const att = lines.slice(start, end);
    expect(att.every((l) => l.length <= 76)).toBe(true);
    expect(Buffer.from(att.join(""), "base64")).toEqual(Buffer.from(bytes));
  });
  it("validates email addresses", () => {
    expect(isPlainEmail("hse.recruitment@company.com")).toBe(true);
    expect(isPlainEmail("not an email")).toBe(false);
  });
});

describe("Google OAuth", () => {
  it("asks only for gmail.compose with offline access and state", () => {
    process.env.GOOGLE_CLIENT_ID = "cid.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "sec";
    delete process.env.GOOGLE_REDIRECT_URI;
    const cfg = googleConfig("https://hse-career-hunter.vercel.app");
    expect(cfg.redirectUri).toBe("https://hse-career-hunter.vercel.app/api/gmail/callback");
    const url = new URL(buildAuthUrl(cfg, "st.ate"));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("scope")).toBe(GMAIL_COMPOSE_SCOPE);
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("st.ate");
  });
  it("needs the client id and secret", () => {
    delete process.env.GOOGLE_CLIENT_ID;
    expect(() => googleConfig("https://x.test")).toThrow(/GOOGLE_CLIENT_ID/);
  });
  it("checks the granted scope", () => {
    expect(hasComposeScope(`openid ${GMAIL_COMPOSE_SCOPE}`)).toBe(true);
    expect(hasComposeScope("https://www.googleapis.com/auth/gmail.readonly")).toBe(false);
    expect(hasComposeScope(undefined)).toBe(false);
  });
  it("binds the state to the cookie and the user", () => {
    const s = newState("user-1");
    expect(stateMatches(s, s, "user-1")).toBe(true);
    expect(stateMatches(s, s, "user-2")).toBe(false);
    expect(stateMatches(s, newState("user-1"), "user-1")).toBe(false);
    expect(stateMatches(null, s, "user-1")).toBe(false);
    expect(stateMatches(s, undefined, "user-1")).toBe(false);
  });
});
