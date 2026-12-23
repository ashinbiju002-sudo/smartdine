import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions/auth";
import { getCurrentUser, homeFor } from "@/lib/auth";
import { sp } from "@/lib/format";
import { safePath } from "@/lib/safe";
import { AUTH_IMAGE } from "@/lib/images";
import { AuthArt } from "@/components/AuthArt";
import { PasswordField } from "@/components/PasswordField";
import { Flash } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Sign in" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LoginPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();
  const next = safePath(sp(params, "next") ?? "", "");
  if (user) redirect(next || homeFor(user.role));
  const nextQs = next ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <div className="auth-wrap bleed bleed-top">
      <div className="auth-form">
        <div className="auth-card">
          <nav className="auth-tabs" aria-label="Account">
            <Link href={`/login${nextQs}`} aria-current="page">
              Sign in
            </Link>
            <Link href={`/register${nextQs}`}>Create account</Link>
          </nav>

          <header className="auth-head">
            <h1>Sign in to SmartDine</h1>
            <p>{next ? "Sign in to continue where you left off" : "Your bookings, pre-orders and saved tables"}</p>
          </header>

          <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

          <form action={loginAction} className="auth-fields">
            <input type="hidden" name="next" value={next} />
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={120} autoFocus />
            </div>
            <PasswordField id="password" name="password" label="Password" autoComplete="current-password" />
            <SubmitButton className="btn btn-gold btn-lg btn-block">
              Sign in
            </SubmitButton>
          </form>

          <p className="auth-switch">
            New to SmartDine? <Link href={`/register${nextQs}`}>Create an account</Link>
          </p>

          <div className="auth-divider">
            <span>Own a restaurant?</span>
          </div>
          <ButtonLink className="btn btn-ghost btn-block" href="/register/partner">
            Become a partner
          </ButtonLink>
        </div>
      </div>
      <AuthArt
        src={AUTH_IMAGE}
        quote="Your table, your time, your food ready when you sit down."
        caption="Live availability · pre-orders timed to your arrival · allergy-aware menus"
      />
    </div>
  );
}
