import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import type { MenuCategory, MenuItem, MenuItemIngredient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { COURSE_LABELS, DIET_LABELS, SPICE_LABELS, inr, sp } from "@/lib/format";
import { ALLERGENS } from "@/lib/logic/allergens";
import { COURSE_ORDER } from "@/lib/logic/timePlanner";
import { addMenuItemAction, bulkPriceAction, toggleMenuItemAction, updateMenuItemAction } from "@/app/actions/partner";
import { Icon } from "@/components/Icon";
import { DietMark, Flash } from "@/components/ui";
import { CloseOnEscape } from "@/components/partner/CloseOnEscape";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { Card, EmptyInline, Kpi, PtHead } from "@/components/partner/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Menu & pricing · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
type Item = MenuItem & { ingredients: MenuItemIngredient[]; category: MenuCategory | null };

const STATUS_FILTERS = { all: "All dishes", available: "Available", off: "Out of stock", allergen: "Allergen data missing" } as const;

function ingredientText(m: Item): string {
  return m.ingredients.map((i) => [i.name, i.allergenTag ?? "", i.removable ? "removable" : ""].join(" | ").replace(/( \| )+$/, "")).join("\n");
}

/** One-click switch that flips a boolean on the dish (availability / pre-order). */
function Toggle({ item, field, on, label, back }: { item: Item; field: "available" | "preorderable"; on: boolean; label: string; back: string }) {
  return (
    <form action={toggleMenuItemAction}>
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="field" value={field} />
      <input type="hidden" name="back" value={back} />
      <SubmitButton className="pt-switch" role="switch" aria-checked={on} aria-label={`${label} for ${item.name}`}>
        <span className="track" aria-hidden />
        <span>{label}</span>
      </SubmitButton>
    </form>
  );
}

function DishForm({ item, back }: { item?: Item; back: string }) {
  const id = (k: string) => `${item?.id ?? "new"}-${k}`;
  return (
    <form action={item ? updateMenuItemAction : addMenuItemAction}>
      {item ? <input type="hidden" name="itemId" value={item.id} /> : null}
      <input type="hidden" name="back" value={back} />
      <div className="form-grid">
        <div className="field full">
          <label htmlFor={id("name")}>Dish name</label>
          <input id={id("name")} name="name" type="text" required minLength={2} maxLength={80} defaultValue={item?.name} />
        </div>
        <div className="field full">
          <label htmlFor={id("desc")}>Description</label>
          <textarea id={id("desc")} name="description" maxLength={300} rows={2} defaultValue={item?.description} />
        </div>
        <div className="field">
          <label htmlFor={id("price")}>Price (₹)</label>
          <input id={id("price")} name="price" type="number" min={1} max={100000} required defaultValue={item?.price} />
        </div>
        <div className="field">
          <label htmlFor={id("prep")}>Prep time (min)</label>
          <input id={id("prep")} name="prepMinutes" type="number" min={1} max={180} required defaultValue={item?.prepMinutes ?? 15} />
        </div>
        <div className="field">
          <label htmlFor={id("course")}>Course</label>
          <select id={id("course")} name="course" defaultValue={item?.course ?? "MAIN"}>
            {COURSE_ORDER.map((c) => (
              <option key={c} value={c}>
                {COURSE_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id("cat")}>Menu section</label>
          <input id={id("cat")} name="category" type="text" maxLength={40} list="menu-sections" placeholder="Chef specials" defaultValue={item?.category?.name ?? ""} />
        </div>
        <div className="field">
          <label htmlFor={id("diet")}>Diet</label>
          <select id={id("diet")} name="dietType" defaultValue={item?.dietType ?? "VEGETARIAN"}>
            <option value="VEGAN">Vegan</option>
            <option value="VEGETARIAN">Vegetarian</option>
            <option value="NON_VEG">Non-vegetarian</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={id("spice")}>Spice level</label>
          <select id={id("spice")} name="spiceLevel" defaultValue={String(item?.spiceLevel ?? 1)}>
            {SPICE_LABELS.map((l, i) => (
              <option key={l} value={i}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="field full">
          <label htmlFor={id("ing")}>Ingredients</label>
          <textarea id={id("ing")} name="ingredients" rows={4} placeholder={"Rice\nCashew | tree_nut\nOnion | | removable"} defaultValue={item ? ingredientText(item) : ""} />
          <p className="hint">One per line: name | allergen | removable. Allergen tags: {ALLERGENS.join(", ")}.</p>
        </div>
        <div className="field full">
          <label htmlFor={id("custom")}>Customisation options</label>
          <input id={id("custom")} name="customizations" type="text" maxLength={200} placeholder="less spicy, no onion" defaultValue={item?.customizations} />
        </div>
      </div>
      <div className="stack-sm">
        <label className="check">
          <input type="checkbox" name="ingredientsComplete" defaultChecked={item?.ingredientsKnown} /> This ingredient list is complete, including all allergens.
        </label>
        <label className="check">
          <input type="checkbox" name="preorderable" defaultChecked={item?.preorderable ?? true} /> Available for pre-order
        </label>
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        <ConfirmSubmit className="btn" pendingLabel="Saving…">
          {item ? "Save changes" : "Add dish"}
        </ConfirmSubmit>
      </div>
    </form>
  );
}

export default async function PartnerMenuPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant } = await requirePartner();
  const [items, categories] = await Promise.all([
    prisma.menuItem.findMany({ where: { restaurantId: restaurant.id }, include: { ingredients: true, category: true }, orderBy: [{ course: "asc" }, { name: "asc" }] }),
    prisma.menuCategory.findMany({ where: { restaurantId: restaurant.id }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);

  const q = (sp(params, "q") ?? "").trim().toLowerCase().slice(0, 60);
  const cat = sp(params, "cat") ?? "";
  const diet = ["VEGAN", "VEGETARIAN", "NON_VEG"].includes(sp(params, "diet") ?? "") ? sp(params, "diet")! : "";
  const status = (Object.keys(STATUS_FILTERS).includes(sp(params, "status") ?? "") ? sp(params, "status") : "all") as keyof typeof STATUS_FILTERS;
  const view = sp(params, "view") === "list" ? "list" : "grid";
  const edit = sp(params, "edit");

  const link = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged: Record<string, string | undefined> = { q: q || undefined, cat: cat || undefined, diet: diet || undefined, status: status === "all" ? undefined : status, view: view === "list" ? "list" : undefined, ...o };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return `/partner/menu${s ? `?${s}` : ""}`;
  };
  const back = link({});

  const shown = items.filter(
    (m) =>
      (!q || m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q)) &&
      (!cat || m.categoryId === cat) &&
      (!diet || m.dietType === diet) &&
      (status === "all" || (status === "available" ? m.available : status === "off" ? !m.available : !m.ingredientsKnown)),
  );
  const missing = items.filter((i) => !i.ingredientsKnown).length;
  const off = items.filter((i) => !i.available).length;
  const avgPrice = items.length ? Math.round(items.reduce((s, i) => s + i.price, 0) / items.length) : 0;
  const usedCats = categories.filter((c) => items.some((i) => i.categoryId === c.id));
  const editing = edit && edit !== "new" ? items.find((i) => i.id === edit) : undefined;

  return (
    <>
      <PtHead
        title="Menu & pricing"
        description="Prices, prep times, availability and allergen data. These drive diner allergy flags, pre-orders and Autopilot."
        actions={
          <ButtonLink href={link({ edit: "new" })} className="btn" scroll={false}>
            <Icon name="plus" /> Add dish
          </ButtonLink>
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="pt-kpis">
        <Kpi label="Dishes" value={items.length} sub={`${usedCats.length} menu sections`} />
        <Kpi label="Available now" value={items.length - off} sub={off ? `${off} out of stock` : "nothing out of stock"} />
        <Kpi label="Allergen data missing" value={missing} sub={missing ? "hidden from allergy-safe picks" : "all dishes confirmed"} />
        <Kpi label="Average price" value={inr(avgPrice)} />
      </div>

      {missing > 0 ? (
        <div className="alert alert-warn">
          <Icon name="alert" />
          <div>
            {missing} dish{missing === 1 ? " has" : "es have"} no confirmed ingredient list. Diners with allergies see &ldquo;allergen data not provided&rdquo;, and Autopilot skips these dishes for them.{" "}
            <Link href={link({ status: "allergen" })}>Review them</Link>
          </div>
        </div>
      ) : null}

      <Card flush>
        <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", display: "grid", gap: 12 }}>
          <form method="get" className="pt-toolbar" role="search">
            {cat ? <input type="hidden" name="cat" value={cat} /> : null}
            {view === "list" ? <input type="hidden" name="view" value="list" /> : null}
            <div className="input-icon">
              <Icon name="search" />
              <input type="search" name="q" defaultValue={q} placeholder="Search dishes" aria-label="Search dishes" />
            </div>
            <label htmlFor="menu-diet" className="sr-only">
              Diet
            </label>
            <select id="menu-diet" name="diet" defaultValue={diet}>
              <option value="">All diets</option>
              <option value="VEGAN">Vegan</option>
              <option value="VEGETARIAN">Vegetarian</option>
              <option value="NON_VEG">Non-vegetarian</option>
            </select>
            <label htmlFor="menu-status" className="sr-only">
              Status
            </label>
            <select id="menu-status" name="status" defaultValue={status}>
              {Object.entries(STATUS_FILTERS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <SubmitButton className="btn btn-ghost">
              Apply
            </SubmitButton>
            <span className="grow" />
            <nav className="pt-seg" aria-label="Layout">
              <Link href={link({ view: undefined })} aria-current={view === "grid" ? "true" : undefined}>
                <Icon name="grid" /> Grid
              </Link>
              <Link href={link({ view: "list" })} aria-current={view === "list" ? "true" : undefined}>
                <Icon name="list" /> List
              </Link>
            </nav>
          </form>
          {usedCats.length ? (
            <nav className="pt-cats" aria-label="Menu sections">
              <Link className="chip-link" href={link({ cat: undefined })} aria-current={!cat ? "true" : undefined}>
                All <span className="pt-num" style={{ opacity: 0.7 }}>{items.length}</span>
              </Link>
              {usedCats.map((c) => (
                <Link key={c.id} className="chip-link" href={link({ cat: c.id })} aria-current={cat === c.id ? "true" : undefined}>
                  {c.name} <span className="pt-num" style={{ opacity: 0.7 }}>{items.filter((i) => i.categoryId === c.id).length}</span>
                </Link>
              ))}
            </nav>
          ) : null}
        </div>

        {items.length === 0 ? (
          <EmptyInline title="No dishes yet">
            <Link href={link({ edit: "new" })} scroll={false}>
              Add your first dish
            </Link>{" "}
            so diners can pre-order.
          </EmptyInline>
        ) : shown.length === 0 ? (
          <EmptyInline title="No dishes match these filters">
            <Link href="/partner/menu">Clear filters</Link>
          </EmptyInline>
        ) : view === "grid" ? (
          <div className="pt-dishes" style={{ padding: 16 }}>
            {shown.map((m) => (
              <article key={m.id} className={`pt-dish${m.available ? "" : " is-off"}`}>
                <div className="pt-dish-body">
                  <div className="pt-dish-top">
                    <div className="pt-dish-name">
                      <DietMark diet={m.dietType} />
                      <span style={{ minWidth: 0 }}>{m.name}</span>
                    </div>
                    <span className="pt-dish-price">{inr(m.price)}</span>
                  </div>
                  <small>
                    {m.category && m.category.name !== COURSE_LABELS[m.course] ? `${m.category.name} · ` : ""}{COURSE_LABELS[m.course]} · {m.prepMinutes} min prep · {SPICE_LABELS[m.spiceLevel]}
                  </small>
                  {m.description ? <p className="pt-dish-desc">{m.description}</p> : null}
                  {/* Only exceptions get a badge; a confirmed allergen list is the normal state. */}
                  {!m.available || !m.ingredientsKnown || !m.preorderable ? (
                    <div className="row-tight">
                      {!m.available ? <span className="badge badge-red">Out of stock</span> : null}
                      {!m.ingredientsKnown ? <span className="badge badge-amber">Allergen data missing</span> : null}
                      {!m.preorderable ? <span className="badge">No pre-order</span> : null}
                    </div>
                  ) : null}
                </div>
                <div className="pt-dish-foot">
                  <Toggle item={m} field="available" on={m.available} label="In stock" back={back} />
                  <Toggle item={m} field="preorderable" on={m.preorderable} label="Pre-order" back={back} />
                  <ButtonLink href={link({ edit: m.id })} className="btn btn-ghost btn-sm" scroll={false}>
                    <Icon name="edit" /> Edit
                  </ButtonLink>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Dish</th>
                  <th>Section</th>
                  <th className="num">Price</th>
                  <th className="num">Prep</th>
                  <th>Allergens</th>
                  <th>In stock</th>
                  <th>Pre-order</th>
                  <th>
                    <span className="sr-only">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div className="pt-dish-name" style={{ color: m.available ? undefined : "var(--muted)" }}>
                        <DietMark diet={m.dietType} /> {m.name}
                      </div>
                      <small>
                        {DIET_LABELS[m.dietType]} · {SPICE_LABELS[m.spiceLevel]}
                      </small>
                    </td>
                    <td className="pt-nowrap">{m.category?.name ?? COURSE_LABELS[m.course]}</td>
                    <td className="num pt-nowrap">{inr(m.price)}</td>
                    <td className="num pt-nowrap">{m.prepMinutes} min</td>
                    <td>{m.ingredientsKnown ? <small>Confirmed</small> : <span className="badge badge-amber">Missing</span>}</td>
                    <td>
                      <Toggle item={m} field="available" on={m.available} label={m.available ? "Yes" : "No"} back={back} />
                    </td>
                    <td>
                      <Toggle item={m} field="preorderable" on={m.preorderable} label={m.preorderable ? "On" : "Off"} back={back} />
                    </td>
                    <td>
                      <ButtonLink href={link({ edit: m.id })} className="btn btn-ghost btn-sm" scroll={false}>
                        Edit
                      </ButtonLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {shown.length && shown.length !== items.length ? <div className="pt-card-foot">Showing {shown.length} of {items.length} dishes</div> : null}
      </Card>

      <Card title="Adjust prices" description="Apply a percentage change to one menu section or the whole menu. Existing pre-orders keep their prices.">
        <form action={bulkPriceAction} className="pt-toolbar" style={{ alignItems: "flex-end" }}>
          <div>
            <label htmlFor="bulk-cat">Section</label>
            <select id="bulk-cat" name="categoryId" defaultValue="">
              <option value="">Whole menu</option>
              {usedCats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bulk-pct">Change (%)</label>
            <input id="bulk-pct" name="percent" type="number" min={-50} max={50} step={1} required placeholder="5 or -10" style={{ width: 130 }} />
          </div>
          <ConfirmSubmit className="btn btn-ghost" title="Change these prices?" confirm="Prices are rounded to the nearest rupee. Existing pre-orders keep their original prices." confirmLabel="Apply change">
            Apply
          </ConfirmSubmit>
        </form>
      </Card>

      <datalist id="menu-sections">
        {categories.map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>

      {edit ? (
        <>
          <CloseOnEscape href={link({ edit: undefined })} />
          <Link href={link({ edit: undefined })} className="pt-scrim" aria-label="Close editor" scroll={false} />
          <aside className="pt-drawer" role="dialog" aria-modal="true" aria-labelledby="dish-title">
            <div className="pt-drawer-head">
              <div>
                <h2 id="dish-title">{editing ? `Edit ${editing.name}` : edit === "new" ? "Add a dish" : "Dish not found"}</h2>
                {editing ? <small>{editing.category?.name ?? COURSE_LABELS[editing.course]}</small> : null}
              </div>
              <Link href={link({ edit: undefined })} className="pt-icon-btn" aria-label="Close" scroll={false}>
                <Icon name="x" />
              </Link>
            </div>
            <div className="pt-drawer-body">
              {editing || edit === "new" ? (
                <DishForm item={editing} back={back} />
              ) : (
                <EmptyInline title="This dish is not on your menu" />
              )}
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
}
