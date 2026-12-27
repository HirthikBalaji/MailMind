import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { checkRateLimit } from "@/lib/rate-limit";
import { runHybridEmailSearch } from "@/lib/ai/search";

const searchRequestSchema = z.object({
  question: z.string().trim().min(2).max(1000),
  conversationId: z.string().min(1).max(64).default("default"),
  stream: z.boolean().optional().default(false),
});

export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const conversationId =
    request.nextUrl.searchParams.get("conversationId") ?? "default";
  const messages = await db.aiChatMessage.findMany({
    where: {
      userId: auth.session.user.id,
      conversationId,
    },
    orderBy: { createdAt: "asc" },
    take: 50,
  });

  return NextResponse.json({ conversationId, messages });
}

export async function DELETE(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const conversationId =
    request.nextUrl.searchParams.get("conversationId") ?? "default";
  await db.aiChatMessage.deleteMany({
    where: { userId: auth.session.user.id, conversationId },
  });

  return NextResponse.json({ ok: true });
}

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const limit = await checkRateLimit(`search:${userId}`, 25, 60);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Search rate limit exceeded. Please wait briefly." },
      { status: 429 }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = searchRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid search query", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  if (parsed.data.stream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          const result = await runHybridEmailSearch({
            userId,
            question: parsed.data.question,
            conversationId: parsed.data.conversationId,
            onToken: (delta) => {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ type: "delta", delta })}\n\n`)
              );
            },
          });
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: "done",
                citations: result.citations,
                matchedCount: result.matchedCount,
                modelId: result.modelId,
                latencyMs: result.latencyMs,
              })}\n\n`
            )
          );
        } catch (err) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: "error",
                error: err instanceof Error ? err.message : "Search failed",
              })}\n\n`
            )
          );
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  try {
    const result = await runHybridEmailSearch({
      userId,
      question: parsed.data.question,
      conversationId: parsed.data.conversationId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "AI search failed",
      },
      { status: 503 }
    );
  }
}
