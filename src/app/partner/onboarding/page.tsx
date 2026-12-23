import type { ReactNode } from "react";
import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { redirect } from "next/navigation";
import type { PartnerApplication, PartnerDocument, RestaurantPhoto, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtHM, sp } from "@/lib/format";
import { BUSINESS_TYPES, canEdit, DOCUMENT_KINDS, DOCUMENTS, normaliseMobile, parseNotApplicable, STATES } from "@/lib/logic/verification";
import { CODE_MINUTES, emailCodesAvailable } from "@/lib/services/contactCodes";
import { ensureApplication, MAX_OTHER_DOCUMENTS, MAX_PHOTOS, restaurantProblems, stepOf, submissionProblems } from "@/lib/services/verification";
import { storageConfigured } from "@/lib/storage";
import {
  changeUnverifiedEmailAction,
  confirmEmailCodeAction,
  removeDocumentAction,
  removePhotoAction,
  saveContactAction,
  saveRestaurantStepAction,
  sendEmailCodeAction,
  setNotApplicableAction,
  submitApplicationAction,
} from "@/app/actions/verification";
import { Icon } from "@/components/Icon";
import { PasswordField } from "@/components/PasswordField";
import { Alert, Flash } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { Card, PtHead } from "@/components/partner/ui";
import { DocumentLine } from "@/components/verification/bits";
import { DocumentUpload } from "@/components/verification/DocumentUpload";
import { MapPicker } from "@/components/verification/MapPicker";
import { PhotoUpload } from "@/components/verification/PhotoUpload";
import { Steps, type StepName } from "@/components/verification/Steps";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Verify your restaurant · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const HEAD: Record<string, [string, string]> = {
  contact: ["Your contact details", "We use these to reach you about your application."],
  restaurant: ["Tell us about your restaurant", "Diners see the name, address, cuisines, hours and photos once you are listed."],
  documents: ["Add your business documents", "Only you and SmartDine administrators can open these. They are never shown to diners."],
  review: ["Check and submit", "Correct anything that is wrong before you submit."],
};

export default async function OnboardingPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser(["PARTNER"]);
  const app = await ensureApplication(user);
  if (!canEdit(app.status)) redirect("/partner/verification");
  const [docs, photos] = await Promise.all([
    prisma.partnerDocument.findMany({ where: { applicationId: app.id, removedAt: null }, orderBy: { uploadedAt: "asc" } }),
    app.restaurantId ? prisma.restaurantPhoto.findMany({ where: { restaurantId: app.restaurantId }, orderBy: { createdAt: "asc" } }) : [],
  ]);
  const problems = submissionProblems(app, user, docs);
  const done: StepName[] = ["account", ...(["contact", "restaurant", "documents"] as const).filter((k) => !problems[k].length)];
  const wanted = sp(params, "step") ?? "";
  const step = wanted in HEAD ? wanted : ((["contact", "restaurant", "documents"] as const).find((k) => problems[k].length) ?? "review");

  return (
    <div className="vf">
      <Steps current={step as StepName} done={done} linked />
      <PtHead title={HEAD[step][0]} description={HEAD[step][1]} />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      {app.decisionNote ? (
        <Alert tone="warn">
          <strong>{app.status === "REJECTED" ? "Why it was not approved" : "What the reviewer asked for"}</strong>
          <br />
          {app.decisionNote}
        </Alert>
      ) : null}
      {step === "contact" ? <Contact user={user} app={app} /> : null}
      {step === "restaurant" ? <RestaurantStepForm app={app} photos={photos} check={sp(params, "check") === "1"} /> : null}
      {step === "documents" ? <Documents app={app} docs={docs} /> : null}
      {step === "review" ? <Review user={user} app={app} docs={docs} photos={photos} problems={problems} /> : null}
    </div>
  );
}

async function Contact({ user, app }: { user: User; app: PartnerApplication }) {
  const available = emailCodesAvailable();
  const code = user.emailVerifiedAt ? null : await prisma.contactCode.findFirst({ where: { userId: user.id, target: user.email, consumedAt: null, expiresAt: { gt: new Date() } } });
  return (
    <>
      <Card title="Business email" action={user.emailVerifiedAt ? <span className="badge badge-green"><Icon name="check" /> Verified</span> : <span className="badge badge-amber">Not verified</span>}>
        <p className="vf-value">{user.email}</p>
        {user.emailVerifiedAt ? null : (
          <>
            {!available ? (
              <p className="hint">Check that this address is right. We do not verify email addresses yet, so an administrator may call you to confirm your details.</p>
            ) : code ? (
              <form action={confirmEmailCodeAction} className="vf-code">
                <div className="field">
                  <label htmlFor="code">6-digit code</label>
                  <input id="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required aria-describedby="code-hint" />
                </div>
                <ConfirmSubmit pendingLabel="Checking…">Verify email</ConfirmSubmit>
                <p className="hint" id="code-hint">The code works for {CODE_MINUTES} minutes. Check your spam folder if it has not arrived.</p>
              </form>
            ) : null}
            {available ? (
              <form action={sendEmailCodeAction}>
                <ConfirmSubmit className={code ? "btn btn-ghost btn-sm" : "btn"} pendingLabel="Sending…">{code ? "Send a new code" : "Send code"}</ConfirmSubmit>
              </form>
            ) : null}
            <details className="vf-more">
              <summary>Wrong email address?</summary>
              <form action={changeUnverifiedEmailAction}>
                <div className="field">
                  <label htmlFor="newEmail">Correct business email</label>
                  <input id="newEmail" name="email" type="email" required maxLength={120} autoComplete="email" />
                </div>
                <PasswordField id="emailPassword" name="password" label="Your password" autoComplete="current-password" />
                <p className="hint" style={{ margin: "8px 0 12px" }}>You will sign in with the new address.</p>
                <ConfirmSubmit className="btn btn-ghost btn-sm">Update email</ConfirmSubmit>
              </form>
            </details>
          </>
        )}
      </Card>
      <Card title="About you">
        <form action={saveContactAction}>
          <div className="field">
            <label htmlFor="phone">Mobile number</label>
            <input id="phone" name="phone" type="tel" required maxLength={20} defaultValue={user.phone ?? ""} autoComplete="tel" aria-describedby="phone-hint" />
            <p className="hint" id="phone-hint">We do not verify mobile numbers by SMS yet. An administrator may call you on this number.</p>
          </div>
          <fieldset className="field">
            <legend className="vf-label">I am</legend>
            <div className="row">
              <label className="chip-check"><input type="radio" name="designation" value="OWNER" required defaultChecked={app.designation === "OWNER"} /> The owner</label>
              <label className="chip-check"><input type="radio" name="designation" value="REPRESENTATIVE" required defaultChecked={app.designation === "REPRESENTATIVE"} /> An authorised representative</label>
            </div>
          </fieldset>
          <ConfirmSubmit pendingLabel="Saving…">Save and continue</ConfirmSubmit>
        </form>
      </Card>
    </>
  );
}

function RestaurantStepForm({ app, photos, check }: { app: PartnerApplication; photos: RestaurantPhoto[]; check: boolean }) {
  const d = stepOf(app);
  const errors = check ? restaurantProblems(d) : {};
  const count = Object.keys(errors).length;
  const field = (name: Exclude<keyof typeof d, "latitude" | "longitude">, label: string, props: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string; full?: boolean } = {}) => {
    const { hint, full, ...rest } = props;
    const error = errors[name];
    return (
      <div className={`field${full ? " full" : ""}`}>
        <label htmlFor={name}>{label}</label>
        <input id={name} name={name} type="text" defaultValue={d[name]} {...rest} aria-invalid={error ? true : undefined} aria-describedby={error ? `${name}-error` : hint ? `${name}-hint` : undefined} />
        {error ? <p className="vf-error" id={`${name}-error`}>{error}</p> : hint ? <p className="hint" id={`${name}-hint`}>{hint}</p> : null}
      </div>
    );
  };
  const section = (title: string, text: string, children: ReactNode) => (
    <div className="pt-form-section">
      <div><h3>{title}</h3><p>{text}</p></div>
      <div className="form-grid">{children}</div>
    </div>
  );
  return (
    <>
      {count ? <Alert tone="error">Your progress is saved. {count === 1 ? "One field needs" : `${count} fields need`} attention below.</Alert> : null}
      <Card>
        <form action={saveRestaurantStepAction} noValidate>
          {section("Business", "As it appears on your sign and licences.", (
            <>
              {field("name", "Restaurant name", { maxLength: 80, full: true })}
              <div className="field">
                <label htmlFor="businessType">Business type</label>
                <select id="businessType" name="businessType" defaultValue={d.businessType} aria-invalid={errors.businessType ? true : undefined}>
                  <option value="">Choose</option>
                  {Object.entries(BUSINESS_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                {errors.businessType ? <p className="vf-error">{errors.businessType}</p> : null}
              </div>
              {field("cuisines", "Cuisines", { maxLength: 120, placeholder: "Kerala, Seafood", hint: "Separate with commas" })}
              <div className="field full">
                <label htmlFor="description">Short description (optional)</label>
                <textarea id="description" name="description" maxLength={500} defaultValue={d.description} />
              </div>
            </>
          ))}
          {section("Address", "Where guests arrive.", (
            <>
              {field("addressLine", "Building and street", { maxLength: 160, full: true, autoComplete: "street-address" })}
              {field("area", "Area or locality", { maxLength: 60, placeholder: "Fort Kochi" })}
              {field("city", "City", { maxLength: 60 })}
              <div className="field">
                <label htmlFor="state">State</label>
                <select id="state" name="state" defaultValue={d.state || "Kerala"} aria-invalid={errors.state ? true : undefined}>
                  {STATES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              {field("pincode", "PIN code", { maxLength: 6, inputMode: "numeric", autoComplete: "postal-code" })}
              <MapPicker latitude={d.latitude} longitude={d.longitude} error={errors.latitude} />
            </>
          ))}
          {section("Contact", "How SmartDine and your guests reach the restaurant.", (
            <>
              {field("contactPhone", "Restaurant phone", { type: "tel", maxLength: 20 })}
              {field("contactEmail", "Restaurant email", { type: "email", maxLength: 120 })}
              {field("website", "Website (optional)", { type: "url", maxLength: 200, placeholder: "https://", full: true })}
            </>
          ))}
          {section("Opening hours", "You can fine-tune booking rules later in Settings.", (
            <>
              {field("openTime", "Opens", { type: "time" })}
              {field("closeTime", "Closes", { type: "time" })}
            </>
          ))}
          <div className="vf-actions">
            <SubmitButton name="intent" value="continue" className="btn">Save details</SubmitButton>
            <SubmitButton name="intent" value="later" className="btn btn-ghost">Save and finish later</SubmitButton>
          </div>
        </form>
      </Card>
      <Card id="photos" title="Photos" description={`Up to ${MAX_PHOTOS}. Show the front, the dining area and your food.`}>
        {!app.restaurantId ? (
          <p className="muted" style={{ margin: 0 }}>Save complete restaurant details first, then add photos here.</p>
        ) : (
          <>
            {photos.length ? (
              <ul className="vf-photos">
                {photos.map((p, i) => (
                  <li key={p.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`Restaurant photo ${i + 1}`} loading="lazy" />
                    <form action={removePhotoAction}>
                      <input type="hidden" name="photoId" value={p.id} />
                      <ConfirmSubmit className="btn btn-ghost btn-sm" confirm="The photo is deleted from your listing." title="Remove this photo?" confirmLabel="Remove photo" danger>Remove</ConfirmSubmit>
                    </form>
                  </li>
                ))}
              </ul>
            ) : null}
            {!storageConfigured() ? <Alert tone="warn">Photo uploads are not available yet. Continue with the other steps.</Alert> : photos.length < MAX_PHOTOS ? <PhotoUpload room={MAX_PHOTOS - photos.length} /> : null}
          </>
        )}
      </Card>
      {app.restaurantId ? <div className="vf-actions"><ButtonLink className="btn" href="/partner/onboarding?step=documents">Continue to documents</ButtonLink></div> : null}
    </>
  );
}

function Documents({ app, docs }: { app: PartnerApplication; docs: PartnerDocument[] }) {
  const na = parseNotApplicable(app.notApplicable);
  const asked = app.requestedKinds.split(",");
  const canUpload = storageConfigured();
  return (
    <>
      <Alert icon="lock">
        Files are stored privately and links to them expire after a minute. Please do not upload Aadhaar cards or other personal identity documents; we do not need them.
      </Alert>
      {!canUpload ? <Alert tone="warn">Document uploads are not available yet. Your other details are saved.</Alert> : null}
      {DOCUMENT_KINDS.map((kind) => {
        const spec = DOCUMENTS[kind];
        const own = docs.filter((x) => x.kind === kind);
        const room = kind !== "OTHER" || own.filter((x) => x.status !== "REPLACE").length < MAX_OTHER_DOCUMENTS;
        return (
          <Card key={kind} title={spec.label} description={spec.help} action={asked.includes(kind) ? <span className="badge badge-gold">Requested</span> : kind === "OTHER" ? <span className="badge">Optional</span> : null}>
            <div className="vf-doc">
              {own.map((doc) => (
                <div key={doc.id} className="vf-doc-row">
                  <DocumentLine doc={doc} />
                  <form action={removeDocumentAction}>
                    <input type="hidden" name="documentId" value={doc.id} />
                    <ConfirmSubmit className="btn btn-ghost btn-sm" confirm={`${doc.fileName} is removed from your application.`} title="Remove this document?" confirmLabel="Remove document" danger>Remove</ConfirmSubmit>
                  </form>
                </div>
              ))}
              {na[kind] && !own.length ? (
                <form action={setNotApplicableAction} className="vf-doc-row">
                  <input type="hidden" name="kind" value={kind} />
                  <input type="hidden" name="clear" value="1" />
                  <p className="grow" style={{ margin: 0 }}><strong>Does not apply:</strong> {na[kind]}</p>
                  <ConfirmSubmit className="btn btn-ghost btn-sm">Add it instead</ConfirmSubmit>
                </form>
              ) : (
                <>
                  {room ? <DocumentUpload key={own.at(-1)?.id ?? "new"} kind={kind} numberLabel={spec.numberLabel} number={own[0]?.number} expiry={spec.expiry} disabled={!canUpload} replacing={own.length > 0 && kind !== "OTHER"} /> : null}
                  {spec.optOut && kind !== "OTHER" && !own.length && !asked.includes(kind) ? (
                    <details className="vf-more">
                      <summary>This does not apply to my business</summary>
                      <form action={setNotApplicableAction}>
                        <input type="hidden" name="kind" value={kind} />
                        <div className="field">
                          <label htmlFor={`na-${kind}`}>Reason</label>
                          <input id={`na-${kind}`} name="reason" type="text" required minLength={5} maxLength={200} placeholder={kind === "GSTIN" ? "Turnover is below the GST registration limit" : ""} />
                          <p className="hint">The reviewer sees this and may still ask for the document.</p>
                        </div>
                        <ConfirmSubmit className="btn btn-ghost btn-sm">Save reason</ConfirmSubmit>
                      </form>
                    </details>
                  ) : null}
                </>
              )}
            </div>
          </Card>
        );
      })}
      <div className="vf-actions">
        <ButtonLink href="/partner/onboarding?step=review" className="btn">Continue to review</ButtonLink>
        <ButtonLink href="/partner/verification" className="btn btn-ghost">Finish later</ButtonLink>
      </div>
    </>
  );
}

function Review({ user, app, docs, photos, problems }: { user: User; app: PartnerApplication; docs: PartnerDocument[]; photos: RestaurantPhoto[]; problems: ReturnType<typeof submissionProblems> }) {
  const na = parseNotApplicable(app.notApplicable);
  const missing = Object.values(problems).flat().length;
  const block = (key: "contact" | "restaurant" | "documents", title: string, body: ReactNode) => (
    <Card title={title} action={<Link className="pt-more" href={`/partner/onboarding?step=${key}`}>Edit<span className="sr-only"> {title.toLowerCase()}</span></Link>}>
      {problems[key].length ? (
        <Alert tone="warn">
          <ul className="vf-problems">{problems[key].map((p) => <li key={p}>{p}</li>)}</ul>
        </Alert>
      ) : null}
      {body}
    </Card>
  );
  const rows = (list: [string, ReactNode][]) => (
    <dl className="vf-facts">
      {list.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="muted">Not added</span>}</dd></div>)}
    </dl>
  );
  return (
    <>
      {block("contact", "Contact", rows([["Name", user.name], ["Role", app.designation === "OWNER" ? "Owner" : app.designation ? "Authorised representative" : ""], ["Business email", `${user.email}${user.emailVerifiedAt ? " (verified)" : " (not verified)"}`], ["Mobile", normaliseMobile(user.phone ?? "") ?? user.phone]]))}
      {block("restaurant", "Restaurant", rows([
        ["Name", app.name], ["Business type", BUSINESS_TYPES[app.businessType]], ["Address", [app.addressLine, app.area, app.city, app.state, app.pincode].filter(Boolean).join(", ")],
        ["Map location", app.latitude !== null && app.longitude !== null ? <a href={`https://www.openstreetmap.org/?mlat=${app.latitude}&mlon=${app.longitude}#map=17/${app.latitude}/${app.longitude}`} target="_blank" rel="noreferrer">Check on the map</a> : ""],
        ["Phone", app.contactPhone], ["Email", app.contactEmail], ["Cuisines", app.cuisines], ["Hours", `${fmtHM(app.openTime)} to ${fmtHM(app.closeTime)}`], ["Website", app.website || "None"], ["Photos", photos.length ? String(photos.length) : "None yet"],
      ]))}
      {block("documents", "Documents", (
        <div className="vf-doc">
          {docs.map((doc) => <div key={doc.id}><small className="vf-doc-kind">{DOCUMENTS[doc.kind as keyof typeof DOCUMENTS].label}</small><DocumentLine doc={doc} /></div>)}
          {Object.entries(na).map(([k, why]) => <p key={k} style={{ margin: 0 }}><strong>{DOCUMENTS[k as keyof typeof DOCUMENTS].label}:</strong> does not apply. {why}</p>)}
        </div>
      ))}
      <Card title="Submit for review">
        <form action={submitApplicationAction}>
          <label className="check">
            <input type="checkbox" name="terms" required />
            <span>I am allowed to act for this business, the details are correct, and I accept the <Link href="/partner-terms" target="_blank">partner terms</Link> and <Link href="/privacy" target="_blank">privacy policy</Link>.</span>
          </label>
          <p className="hint" style={{ margin: "12px 0 16px" }}>You cannot edit the application while it is being reviewed.</p>
          <div className="vf-actions">
            <ConfirmSubmit disabled={missing > 0} pendingLabel="Submitting…">{app.submissions ? "Submit again" : "Submit application"}</ConfirmSubmit>
            <ButtonLink href="/partner/verification" className="btn btn-ghost">Finish later</ButtonLink>
          </div>
          {missing ? <p className="hint">{missing === 1 ? "One item" : `${missing} items`} above must be completed first.</p> : null}
        </form>
      </Card>
    </>
  );
}
