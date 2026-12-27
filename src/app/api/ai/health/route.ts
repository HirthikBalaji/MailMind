import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { getAIProvider } from "@/lib/ai/nim-provider";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const result = await getAIProvider().healthCheck();
  return NextResponse.json(result, { status: result.ok ? 200 : 503 });
}
