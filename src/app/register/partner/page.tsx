import { emailCodesAvailable } from "@/lib/services/contactCodes";
import Link from "next/link";
import { redirect } from "next/navigation";
import { registerPartnerAction } from "@/app/actions/verification";
import { getCurrentUser, homeFor } from "@/lib/auth";
import { sp } from "@/lib/format";
import { PARTNER_IMAGE } from "@/lib/images";
import { AuthArt } from "@/components/AuthArt";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Icon } from "@/components/Icon";
import { PasswordField } from "@/components/PasswordField";
import { Flash } from "@/components/ui";
import { Steps } from "@/components/verification/Steps";

export const metadata = { title: "List your restaurant" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function PartnerRegisterPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();
  if (user) redirect(homeFor(user.role));

  return (
    <div className="auth-wrap bleed bleed-top">
      <div className="auth-form">
        <div className="auth-card auth-card-wide">
          <Steps current="account" />
          <header className="auth-head">
            <h1>List your restaurant</h1>
            <p>Create your partner account first. You can stop and continue later.</p>
          </header>
          <Flash error={sp(params, "error")} />
          <form action={registerPartnerAction} className="auth-fields">
            <div className="field">
              <label htmlFor="name">Full name</label>
              <input id="name" name="name" type="text" autoComplete="name" required minLength={2} maxLength={60} />
            </div>
            <div className="field">
              <label htmlFor="email">Business email</label>
              <input id="email" name="email" type="email" autoComplete="email" required maxLength={120} aria-describedby="email-hint" />
              <p className="hint" id="email-hint">{emailCodesAvailable() ? "We send a code here to verify it" : "You sign in with this address"}</p>
            </div>
            <div className="field">
              <label htmlFor="phone">Mobile number</label>
              <input id="phone" name="phone" type="tel" autoComplete="tel" placeholder="98765 43210" required maxLength={20} aria-describedby="phone-hint" />
              <p className="hint" id="phone-hint">Used by SmartDine if there is a question about your application</p>
            </div>
            <PasswordField id="password" name="password" label="Password" autoComplete="new-password" minLength={8} hint="At least 8 characters, with a letter and a number" />
            <fieldset className="auth-role">
              <legend>I am</legend>
              <div className="role-pick">
                <label>
                  <input type="radio" name="designation" value="OWNER" required />
                  <Icon name="store" />
                  The owner
                </label>
                <label>
                  <input type="radio" name="designation" value="REPRESENTATIVE" required />
                  <Icon name="user" />
                  An authorised representative
                </label>
              </div>
            </fieldset>
            <ConfirmButton className="btn btn-gold btn-lg btn-block">Create partner account</ConfirmButton>
          </form>
          <p className="auth-switch">
            Already a partner? <Link href="/login">Sign in</Link>
            <br />
            Want to book tables instead? <Link href="/register">Create a diner account</Link>
          </p>
        </div>
      </div>
      <AuthArt src={PARTNER_IMAGE} quote="Fill tables, time the kitchen, see your peak hours." caption="Restaurants are listed after SmartDine reviews their business details" />
    </div>
  );
}
