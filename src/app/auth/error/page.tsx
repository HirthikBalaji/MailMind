import Link from "next/link";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { MailMindLogo } from "@/components/ui/input";

const ERROR_MESSAGES: Record<string, { title: string; detail: string }> = {
  oauth_not_configured: {
    title: "Google OAuth credentials are not configured",
    detail:
      "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in your .env file, then restart MailMind.",
  },
  access_denied: {
    title: "Google sign-in was cancelled",
    detail:
      "You cancelled the Google permission request. MailMind requires read-only Gmail permission to analyze your inbox.",
  },
  missing_gmail_scope: {
    title: "Gmail read-only permission is required",
    detail:
      "On the Google consent screen, please ensure the read-only Gmail permission checkbox is selected so MailMind can synchronize your messages.",
  },
  invalid_oauth_state: {
    title: "Security state validation failed",
    detail:
      "Your sign-in session could not be verified. Please start the Google sign-in flow again.",
  },
  expired_oauth_state: {
    title: "Sign-in request expired",
    detail:
      "The Google sign-in window timed out after 10 minutes. Please try signing in again.",
  },
  callback_failed: {
    title: "Unable to complete Google authentication",
    detail:
      "Google returned an unexpected token exchange error. Verify your OAuth redirect URI and try again.",
  },
};

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason = "callback_failed" } = await searchParams;
  const info = ERROR_MESSAGES[reason] ?? ERROR_MESSAGES.callback_failed!;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FBFBFD] px-6 py-12">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-black/10 bg-white p-8 shadow-xs">
        <MailMindLogo />
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50/70 p-4 text-red-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div className="space-y-1">
            <h1 className="text-sm font-semibold">{info.title}</h1>
            <p className="text-xs leading-relaxed text-red-800">{info.detail}</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#525866] hover:text-[#1D1D1F]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </Link>
          <a
            href="/api/auth/google"
            className="inline-flex h-9 items-center justify-center rounded-lg bg-[#0071E3] px-4 text-sm font-medium text-white hover:bg-[#0062C4]"
          >
            Try again
          </a>
        </div>
      </div>
    </div>
  );
}
