import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { generatePkcePair } from "@/lib/gmail/oauth";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { CSRF_COOKIE_NAME } from "@/lib/auth/session";
import { signValue } from "@/lib/crypto";

describe("OAuth PKCE & CSRF Request Protection", () => {
  it("generates distinct PKCE verifiers and S256 challenges", () => {
    const a = generatePkcePair();
    const b = generatePkcePair();
    expect(a.codeVerifier).not.toBe(b.codeVerifier);
    expect(a.codeChallenge).not.toBe(a.codeVerifier);
    expect(a.codeChallenge.length).toBeGreaterThan(20);
  });

  it("blocks state-changing POST requests without matching CSRF cookie and header", () => {
    const reqMissing = new NextRequest("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    expect(verifyCsrfRequest(reqMissing)?.status).toBe(403);

    const reqBadOrigin = new NextRequest("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: { origin: "https://evil.attacker" },
    });
    expect(verifyCsrfRequest(reqBadOrigin)?.status).toBe(403);

    const token = "csrf-token-valid-123";
    const reqValid = new NextRequest("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "x-mailmind-csrf": token,
        cookie: `${CSRF_COOKIE_NAME}=${signValue(token)}`,
      },
    });
    expect(verifyCsrfRequest(reqValid)).toBeNull();
  });
});
