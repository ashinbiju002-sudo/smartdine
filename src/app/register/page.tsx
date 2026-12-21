import Link from "next/link";
import { redirect } from "next/navigation";
import { registerAction } from "@/app/actions/auth";
import { getCurrentUser, homeFor } from "@/lib/auth";
import { sp } from "@/lib/format";
import { safePath } from "@/lib/safe";
import { AUTH_IMAGE, PARTNER_IMAGE } from "@/lib/images";
import { AuthArt } from "@/components/AuthArt";
import { Icon } from "@/components/Icon";
import { PasswordField } from "@/components/PasswordField";
import { Flash } from "@/components/ui";

export const metadata = { title: "Create account" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function RegisterPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();
  if (user) redirect(homeFor(user.role));
  const partner = sp(params, "role") === "PARTNER";
  const next = safePath(sp(params, "next") ?? "", "");
  const nextQs = next ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <div className="auth-wrap bleed bleed-top">
      <div className="auth-form">
        <div className="auth-card">
          <nav className="auth-tabs" aria-label="Account">
            <Link href={`/login${nextQs}`}>Sign in</Link>
            <Link href={`/register${nextQs}`} aria-current="page">
              Create account
            </Link>
          </nav>

          <header className="auth-head">
            <h1>Create your account</h1>
            <p>Takes less than a minute</p>
          </header>

          <Flash error={sp(params, "error")} />

          <form action={registerAction} className="auth-fields">
            <fieldset className="auth-role">
              <legend>I want to</legend>
              <div className="role-pick">
                <label>
                  <input type="radio" name="role" value="CUSTOMER" defaultChecked={!partner} />
                  <Icon name="utensils" />
                  Book tables
                  <small>Diner account</small>
                </label>
                <label>
                  <input type="radio" name="role" value="PARTNER" defaultChecked={partner} />
                  <Icon name="store" />
                  List my restaurant
                  <small>Partner account</small>
                </label>
              </div>
            </fieldset>
            <div className="field">
              <label htmlFor="name">Full name</label>
              <input id="name" name="name" type="text" autoComplete="name" placeholder="Anu Thomas" required minLength={2} maxLength={60} />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={120} />
            </div>
            <div className="field">
              <label htmlFor="phone">
                Phone <span className="auth-optional">optional</span>
              </label>
              <input id="phone" name="phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" maxLength={20} aria-describedby="phone-hint" />
              <p className="hint" id="phone-hint">
                Shared only with restaurants you book
              </p>
            </div>
            <PasswordField id="password" name="password" label="Password" autoComplete="new-password" minLength={8} hint="At least 8 characters, with a letter and a number" />
            <button className="btn btn-gold btn-lg btn-block" type="submit">
              Create account
            </button>
            <p className="hint auth-note">Partner restaurants go live after a quick admin review</p>
          </form>

          <p className="auth-switch">
            Already have an account? <Link href={`/login${nextQs}`}>Sign in</Link>
          </p>
        </div>
      </div>
      <AuthArt
        src={partner ? PARTNER_IMAGE : AUTH_IMAGE}
        quote={partner ? "Fill tables, time the kitchen, see your peak hours." : "Book in seconds. Eat what suits you."}
        caption={partner ? "Listings go live after a quick admin review" : "Recommendations from your own taste, not paid placements"}
      />
    </div>
  );
}
