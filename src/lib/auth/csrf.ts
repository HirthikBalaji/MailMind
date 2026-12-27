import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifySignedValue } from "../crypto";
import { getEnv } from "../env";
import { CSRF_COOKIE_NAME } from "./session";

export function verifyCsrfRequest(request: NextRequest): NextResponse | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }

  const appOrigin = new URL(getEnv().APP_URL).origin;
  const origin = request.headers.get("origin");
  if (origin && origin !== appOrigin) {
    return NextResponse.json(
      { error: "Invalid request origin" },
      { status: 403 }
    );
  }

  const csrfCookie = request.cookies.get(CSRF_COOKIE_NAME)?.value;
  const csrfHeader = request.headers.get("x-mailmind-csrf");
  if (!csrfCookie || !csrfHeader) {
    return NextResponse.json(
      { error: "Missing CSRF verification token" },
      { status: 403 }
    );
  }

  const expectedToken = verifySignedValue(csrfCookie);
  if (!expectedToken) {
    return NextResponse.json(
      { error: "Invalid CSRF cookie signature" },
      { status: 403 }
    );
  }

  const headerBuf = Buffer.from(csrfHeader);
  const expectedBuf = Buffer.from(expectedToken);
  if (
    headerBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(headerBuf, expectedBuf)
  ) {
    return NextResponse.json(
      { error: "CSRF token mismatch" },
      { status: 403 }
    );
  }

  return null;
}
