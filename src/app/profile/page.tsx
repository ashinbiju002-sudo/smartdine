import { requireUser } from "@/lib/auth";
import { SPICE_LABELS, sp } from "@/lib/format";
import { ALLERGENS, ALLERGEN_LABELS, splitList } from "@/lib/logic/allergens";
import { updateProfileAction } from "@/app/actions/customer";
import { changePasswordAction } from "@/app/actions/auth";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { initials } from "@/components/ui";
import { PasswordField } from "@/components/PasswordField";
import { Flash, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Profile & preferences" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ProfilePage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser(["CUSTOMER"]);
  const allergies = splitList(user.allergies);
  const [visits, reviews, favs] = await Promise.all([
    prisma.reservation.count({ where: { customerId: user.id, status: "COMPLETED" } }),
    prisma.review.count({ where: { customerId: user.id } }),
    prisma.favorite.count({ where: { userId: user.id } }),
  ]);

  return (
    <>
      <PageHeader title="Profile & food preferences" subtitle="Used by recommendations, menu flags, Autopilot, comparisons and the assistant" />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      <section className="card row" style={{ gap: 18 }}>
        <span className="avatar" style={{ width: 56, height: 56, fontSize: "1.2rem" }}>{initials(user.name)}</span>
        <div className="grow">
          <strong style={{ fontSize: "1.1rem" }}>{user.name}</strong>
          <small style={{ display: "block" }}>
            {user.email} · member since {fmtDate(user.createdAt)}
          </small>
        </div>
        <dl className="kv" style={{ gridTemplateColumns: "auto auto auto auto auto auto" }}>
          <dt>Visits</dt>
          <dd>{visits}</dd>
          <dt>Reviews</dt>
          <dd>{reviews}</dd>
          <dt>Favourites</dt>
          <dd>{favs}</dd>
        </dl>
      </section>
      <div className="split">
      <div className="stack">
      <form action={updateProfileAction} className="card">
        <h2>Details & diet</h2>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="name">Name</label>
            <input id="name" name="name" type="text" defaultValue={user.name} required />
          </div>
          <div className="field">
            <label htmlFor="phone">Phone</label>
            <input id="phone" name="phone" type="tel" defaultValue={user.phone ?? ""} />
            <p className="hint">Visible only to restaurants you book with.</p>
          </div>
          <div className="field">
            <label htmlFor="dietType">Dietary type</label>
            <select id="dietType" name="dietType" defaultValue={user.dietType}>
              <option value="ANY">No restriction</option>
              <option value="VEGETARIAN">Vegetarian</option>
              <option value="VEGAN">Vegan</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="spiceMax">Maximum spice level</label>
            <select id="spiceMax" name="spiceMax" defaultValue={String(user.spiceMax)}>
              {SPICE_LABELS.map((l, i) => (
                <option key={l} value={i}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div className="field full">
            <label>Allergies</label>
            <div className="chips">
              {ALLERGENS.map((a) => (
                <label key={a} className="chip-check">
                  <input type="checkbox" name="allergies" value={a} defaultChecked={allergies.includes(a)} /> {ALLERGEN_LABELS[a]}
                </label>
              ))}
            </div>
            <p className="hint">
              Dishes without restaurant-provided ingredient data are never treated as safe for you. Always confirm severe allergies with staff.
            </p>
          </div>
          <div className="field full">
            <label htmlFor="dislikes">Disliked ingredients</label>
            <input id="dislikes" name="dislikes" type="text" defaultValue={user.dislikes} placeholder="onion, mushroom, coriander" />
            <p className="hint">Comma separated.</p>
          </div>
        </div>
        <SubmitButton className="btn btn-gold">
          Save preferences
        </SubmitButton>
      </form>
      </div>
      <aside className="stack">
        <form action={changePasswordAction} className="card stack-sm">
          <h2 className="row-tight" style={{ margin: 0 }}>Change password</h2>
          <input type="hidden" name="back" value="/profile" />
          <input type="text" name="username" autoComplete="username" defaultValue={user.email} hidden readOnly />
          <PasswordField id="current" name="current" label="Current password" autoComplete="current-password" />
          <PasswordField id="password" name="password" label="New password" autoComplete="new-password" hint="At least 8 characters, with a letter and a number." minLength={8} />
          <PasswordField id="confirm" name="confirm" label="Repeat new password" autoComplete="new-password" minLength={8} />
          <SubmitButton className="btn" style={{ justifySelf: "start" }}>
            Update password
          </SubmitButton>
          <p className="hint" style={{ margin: 0 }}>Other signed-in devices will be signed out.</p>
        </form>
      </aside>
      </div>
    </>
  );
}
