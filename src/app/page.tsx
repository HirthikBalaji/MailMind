import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { isGoogleOAuthConfigured } from "@/lib/env";
import { LandingPage } from "@/components/landing/landing-page";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getCurrentSession();
  if (session) {
    redirect("/dashboard");
  }

  return <LandingPage googleOAuthConfigured={isGoogleOAuthConfigured()} />;
}
