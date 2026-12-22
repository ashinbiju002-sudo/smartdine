// The verification service against a throwaway PostgreSQL, with storage and email replaced by fakes.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PartnerApplication, User } from "@prisma/client";
import { useTestDatabase } from "./support/db";

process.env.QR_SECRET = "test-secret-".repeat(4);
process.env.RAZORPAY_KEY_ID = "rzp_test_x";
process.env.RAZORPAY_KEY_SECRET = "x";
process.env.CRON_SECRET = "cron-secret-for-tests";

const files = new Map<string, Buffer>();
const mail: { to: string; subject: string; text: string }[] = [];
const state = { storage: true, email: true, user: null as User | null };
vi.mock("../src/lib/storage", () => ({
  DOCUMENT_BUCKET: "partner-documents",
  PHOTO_BUCKET: "restaurant-photos",
  storageConfigured: () => state.storage,
  putFile: async (bucket: string, path: string, data: Buffer) => void files.set(`${bucket}/${path}`, data),
  removeFiles: async (bucket: string, paths: string[]) => paths.forEach((p) => files.delete(`${bucket}/${p}`)),
  signedUrl: async (path: string) => `https://storage.test/${path}?token=t`,
  publicUrl: (path: string) => `https://storage.test/public/${path}`,
}));
vi.mock("../src/lib/email", async (orig) => ({
  ...(await orig<typeof import("../src/lib/email")>()),
  emailEnabled: () => state.email,
  sendEmail: async (m: { to: string; subject: string; text: string }) => (mail.push(m), true),
}));
vi.mock("../src/lib/background", () => ({ inBackground: (fn: () => Promise<unknown>) => void fn() }));
vi.mock("../src/lib/auth", () => ({ getCurrentUser: async () => state.user }));
vi.mock("../src/lib/services/recovery", () => ({ triggerRecovery: async () => undefined }));

let prisma: typeof import("../src/lib/db").prisma;
let v: typeof import("../src/lib/services/verification");
let codes: typeof import("../src/lib/services/contactCodes");
let admin: User, diner: User;
let n = 0;

const PDF = (tag: string) => Buffer.from(`%PDF-1.7\n1 0 obj <</T (${tag})>> endobj\n%%EOF\n`);
const DAY = 86_400_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
const details = (name: string) => ({
  name, description: "", businessType: "RESTAURANT", addressLine: "12 Beach Road", area: "Fort Kochi", city: "Kochi", state: "Kerala", pincode: "682001", latitude: 9.96, longitude: 76.24,
  contactPhone: `98${String(10_000_000 + n).padStart(8, "0")}`, contactEmail: "r@test.in", cuisines: "Kerala, Seafood", openTime: "00:00", closeTime: "23:59", website: "",
});
const user = (role: string, extra = {}) => prisma.user.create({ data: { email: `u${++n}@test.in`, name: `User ${n}`, role, passwordHash: "x", phone: "+919876543210", ...extra } });
const upload = (u: User, over: Partial<Parameters<typeof v.uploadDocument>[1]> = {}) =>
  v.uploadDocument(u, { kind: "FSSAI", number: `1${String(++n).padStart(13, "0")}`, expiresOn: inDays(300), fileName: "a.pdf", data: PDF(`f${n}`), ...over });

async function ready(name = `Place ${++n}`) {
  const owner = await user("PARTNER", { emailVerifiedAt: new Date() });
  await v.ensureApplication(owner);
  await prisma.partnerApplication.update({ where: { ownerId: owner.id }, data: { designation: "OWNER" } });
  expect(await v.saveRestaurantStep(owner, details(name))).toMatchObject({ ok: true, value: { problems: {} } });
  expect((await upload(owner)).ok).toBe(true);
  expect((await upload(owner, { kind: "OWNERSHIP", number: "", expiresOn: "", data: PDF(`own${n}`) })).ok).toBe(true);
  await v.setNotApplicable(owner, "TRADE_LICENCE", "Applied for, not issued");
  await v.setNotApplicable(owner, "GSTIN", "Below the limit");
  const app = await prisma.partnerApplication.findUniqueOrThrow({ where: { ownerId: owner.id } });
  return { owner, app, restaurantId: app.restaurantId! };
}
const status = (a: PartnerApplication) => prisma.partnerApplication.findUniqueOrThrow({ where: { id: a.id }, include: { restaurant: true } });
async function verified() {
  const x = await ready();
  expect(await v.submitApplication(x.owner, true)).toMatchObject({ ok: true });
  expect(await v.decide(admin, x.app.id, "START_REVIEW")).toMatchObject({ ok: true });
  expect(await v.decide(admin, x.app.id, "APPROVE", { duplicatesChecked: true })).toMatchObject({ ok: true });
  return x;
}

beforeAll(async () => {
  await useTestDatabase("verification");
  prisma = (await import("../src/lib/db")).prisma;
  v = await import("../src/lib/services/verification");
  codes = await import("../src/lib/services/contactCodes");
  admin = await user("ADMIN");
  diner = await user("CUSTOMER");
}, 60_000);
afterAll(async () => prisma?.$disconnect());
beforeEach(() => Object.assign(state, { storage: true, email: true, user: null }));

describe("applying", () => {
  it("saves an unfinished form, then creates a draft restaurant that is not public", async () => {
    const owner = await user("PARTNER");
    const half = await v.saveRestaurantStep(owner, { ...details("Half"), pincode: "12", latitude: null });
    expect(half.ok && Object.keys(half.value.problems)).toEqual(expect.arrayContaining(["pincode", "latitude"]));
    let app = await prisma.partnerApplication.findUniqueOrThrow({ where: { ownerId: owner.id } });
    expect(app).toMatchObject({ status: "DRAFT", name: "Half", restaurantId: null });
    await v.saveRestaurantStep(owner, details("Half"));
    app = await prisma.partnerApplication.findUniqueOrThrow({ where: { ownerId: owner.id } });
    expect((await status(app)).restaurant).toMatchObject({ status: "DRAFT", verifiedAt: null });
  });

  it("accepts an unverified email only when no codes can be sent, and never marks it verified", async () => {
    const x = await ready();
    await prisma.user.update({ where: { id: x.owner.id }, data: { emailVerifiedAt: null } });
    expect(await v.submitApplication(x.owner, true)).toMatchObject({ ok: false, error: "Verify your business email." });
    state.email = false;
    try {
      expect(await v.submitApplication(x.owner, true)).toMatchObject({ ok: true });
    } finally {
      state.email = true;
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: x.owner.id } })).emailVerifiedAt).toBeNull();
    expect(await status(x.app)).toMatchObject({ status: "PENDING" });
  });

  it("refuses to submit without a verified email, complete documents or accepted terms", async () => {
    const x = await ready();
    expect(await v.submitApplication(x.owner, false)).toMatchObject({ ok: false, error: expect.stringMatching(/terms/) });
    await prisma.user.update({ where: { id: x.owner.id }, data: { emailVerifiedAt: null } });
    expect(await v.submitApplication(x.owner, true)).toMatchObject({ ok: false, error: "Verify your business email." });
    await prisma.user.update({ where: { id: x.owner.id }, data: { emailVerifiedAt: new Date() } });
    await prisma.partnerDocument.updateMany({ where: { applicationId: x.app.id, kind: "OWNERSHIP" }, data: { removedAt: new Date() } });
    expect(await v.submitApplication(x.owner, true)).toMatchObject({ ok: false, error: expect.stringMatching(/ownership/i) });
  });

  it("submits once even when pressed twice, notifies admins, then locks editing", async () => {
    const x = await ready();
    const both = await Promise.all([v.submitApplication(x.owner, true), v.submitApplication(x.owner, true)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.verificationEvent.count({ where: { applicationId: x.app.id } })).toBe(1);
    expect(await status(x.app)).toMatchObject({ status: "PENDING", restaurant: { status: "PENDING" } });
    expect(await prisma.notification.count({ where: { userId: admin.id, link: `/admin/verification/${x.app.id}` } })).toBe(1);
    expect((await v.saveRestaurantStep(x.owner, details("Changed"))).ok).toBe(false);
    expect((await upload(x.owner)).ok).toBe(false);
  });
});

describe("documents", () => {
  it("validates numbers and dates, stores under a random path, and keeps files private to owner and admins", async () => {
    const x = await ready();
    const other = await user("PARTNER");
    expect((await upload(x.owner, { number: "123" })).ok).toBe(false);
    expect(await upload(x.owner, { expiresOn: inDays(-2) })).toMatchObject({ ok: false, error: expect.stringMatching(/expired/) });
    expect((await upload(x.owner, { expiresOn: "" })).ok).toBe(false);
    expect((await upload(x.owner, { data: Buffer.from("MZ") })).ok).toBe(false);
    const up = await upload(x.owner, { fileName: "../../my licence.pdf" });
    if (!up.ok) throw new Error(up.error);
    expect(up.value.path).toMatch(new RegExp(`^${x.app.id}/[0-9a-f-]{36}\\.pdf$`));
    expect(up.value.fileName).toBe("my licence.pdf");
    expect(await prisma.partnerDocument.count({ where: { applicationId: x.app.id, kind: "FSSAI", removedAt: null } })).toBe(1);

    expect(await v.documentFor(x.owner, up.value.id)).not.toBeNull();
    expect(await v.documentFor(other, up.value.id)).toBeNull();
    expect(await v.documentFor(diner, up.value.id)).toBeNull();
    expect((await v.removeDocument(other, up.value.id)).ok).toBe(false);
    expect(await v.documentFor(admin, up.value.id)).not.toBeNull();
    expect(await prisma.activityLog.count({ where: { action: "VERIFICATION_DOCUMENT_VIEWED", entityId: up.value.id, actorId: admin.id } })).toBe(1);
  });

  it("guards the document link and the upload address", async () => {
    const x = await ready();
    const doc = await prisma.partnerDocument.findFirstOrThrow({ where: { applicationId: x.app.id } });
    const { GET } = await import("../src/app/documents/[id]/route");
    const { POST } = await import("../src/app/api/partner/documents/route");
    const open = () => GET(new Request("https://app.test"), { params: Promise.resolve({ id: doc.id }) });
    for (const who of [null, diner, await user("PARTNER")]) {
      state.user = who;
      expect((await open()).status).toBe(404);
    }
    state.user = x.owner;
    const r = await open();
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toContain("token=");
    expect(r.headers.get("cache-control")).toContain("no-store");

    const post = (origin: string) => POST(new Request("https://app.test/api", { method: "POST", headers: { origin, "x-forwarded-host": "app.test", "content-length": "10" }, body: new FormData() }));
    state.user = diner;
    expect((await post("https://app.test")).status).toBe(401);
    state.user = x.owner;
    expect((await post("https://evil.test")).status).toBe(403);
  });

  it("says so when storage is not configured", async () => {
    state.storage = false;
    expect(await upload(await user("PARTNER"))).toMatchObject({ ok: false, error: expect.stringMatching(/not available/) });
  });
});

describe("decisions", () => {
  it("approves only from review, lists the restaurant and gives the badge", async () => {
    const x = await ready();
    expect((await v.decide(admin, x.app.id, "APPROVE", { duplicatesChecked: true })).ok).toBe(false);
    await v.submitApplication(x.owner, true);
    expect((await v.decide(admin, x.app.id, "APPROVE", { duplicatesChecked: true })).ok).toBe(false);
    await v.decide(admin, x.app.id, "START_REVIEW");
    for (const who of [x.owner, diner]) expect((await v.decide(who, x.app.id, "APPROVE", { duplicatesChecked: true })).ok).toBe(false);
    const two = await Promise.all([v.decide(admin, x.app.id, "APPROVE", { duplicatesChecked: true }), v.decide(admin, x.app.id, "REJECT", { reason: "Not genuine" })]);
    expect(two.filter((r) => r.ok)).toHaveLength(1);
  });

  it("records approval in the history and tells the partner", async () => {
    const x = await verified();
    const s = await status(x.app);
    expect(s).toMatchObject({ status: "VERIFIED", restaurant: { status: "APPROVED" } });
    expect(s.restaurant!.verifiedAt).not.toBeNull();
    const e = await prisma.verificationEvent.findFirstOrThrow({ where: { applicationId: x.app.id, action: "APPROVE" } });
    expect(e).toMatchObject({ actorId: admin.id, actorName: admin.name, fromStatus: "UNDER_REVIEW", toStatus: "VERIFIED" });
    expect(await prisma.notification.count({ where: { userId: x.owner.id, title: "You are verified" } })).toBe(1);
    await expect(prisma.verificationEvent.update({ where: { id: e.id }, data: { reason: "x" } })).rejects.toThrow(/append-only/);
    await expect(prisma.verificationEvent.delete({ where: { id: e.id } })).rejects.toThrow(/append-only/);
  });

  it("asks for documents, takes a resubmission, and rejects with a reason", async () => {
    const x = await ready();
    await v.submitApplication(x.owner, true);
    await v.decide(admin, x.app.id, "START_REVIEW");
    expect((await v.decide(admin, x.app.id, "REQUEST_INFO", { reason: "" })).ok).toBe(false);
    await v.decide(admin, x.app.id, "REQUEST_INFO", { reason: "The scan is unreadable", requested: ["FSSAI", "GSTIN", "nonsense"] });
    expect(await status(x.app)).toMatchObject({ status: "INFO_REQUIRED", requestedKinds: "FSSAI,GSTIN", decisionNote: "The scan is unreadable" });
    expect((await v.submitApplication(x.owner, true)).ok).toBe(false);
    expect((await upload(x.owner)).ok).toBe(true);
    expect((await v.submitApplication(x.owner, true)).ok).toBe(false); // GST was requested, so the opt-out no longer counts
    expect((await upload(x.owner, { kind: "GSTIN", number: "27AAPFU0939F1ZV", expiresOn: "" })).ok).toBe(true);
    expect(await v.submitApplication(x.owner, true)).toMatchObject({ ok: true });
    await v.decide(admin, x.app.id, "START_REVIEW");
    await v.decide(admin, x.app.id, "REJECT", { reason: "The licence belongs to another business" });
    expect(await status(x.app)).toMatchObject({ status: "REJECTED", submissions: 2, restaurant: { status: "REJECTED", verifiedAt: null } });
    expect((await v.submitApplication(x.owner, true)).ok).toBe(true);
    const actions = (await prisma.verificationEvent.findMany({ where: { applicationId: x.app.id }, orderBy: { createdAt: "asc" } })).map((e) => e.action);
    expect(actions).toEqual(["SUBMITTED", "START_REVIEW", "REQUEST_INFO", "RESUBMITTED", "START_REVIEW", "REJECT", "RESUBMITTED"]);
  });

  it("does not approve a document that expired while waiting", async () => {
    const x = await ready();
    await v.submitApplication(x.owner, true);
    await v.decide(admin, x.app.id, "START_REVIEW");
    await prisma.partnerDocument.updateMany({ where: { applicationId: x.app.id, kind: "FSSAI" }, data: { expiresOn: new Date(Date.now() - DAY) } });
    expect(await v.decide(admin, x.app.id, "APPROVE", { duplicatesChecked: true })).toMatchObject({ ok: false, error: expect.stringMatching(/expired/) });
  });

  it("finds duplicates and makes the admin confirm them", async () => {
    const a = await ready("Twin House");
    const b = await ready("twin house");
    const first = await prisma.partnerDocument.findFirstOrThrow({ where: { applicationId: a.app.id, kind: "FSSAI" } });
    await upload(b.owner, { number: first.number });
    const docs = await prisma.partnerDocument.findMany({ where: { applicationId: b.app.id, removedAt: null } });
    const d = await v.findDuplicates(b.app, docs);
    expect(d).toHaveLength(1);
    expect(d[0].reasons).toEqual(expect.arrayContaining(["Same name and PIN code", "Same FSSAI number"]));
    await v.submitApplication(b.owner, true);
    await v.decide(admin, b.app.id, "START_REVIEW");
    expect(await v.decide(admin, b.app.id, "APPROVE")).toMatchObject({ ok: false, error: expect.stringMatching(/duplicates/) });
    expect((await v.decide(admin, b.app.id, "APPROVE", { duplicatesChecked: true })).ok).toBe(true);
  });
});

describe("what an unapproved restaurant cannot do", () => {
  async function tryEverything(restaurantId: string, owner: User) {
    const { createReservation } = await import("../src/lib/services/reservations");
    const { createPreorder } = await import("../src/lib/services/orders");
    const { startCheckout } = await import("../src/lib/services/payments");
    const { lookupPass, confirmCheckIn } = await import("../src/lib/services/checkin");
    const table = await prisma.restaurantTable.create({ data: { restaurantId, label: `T${++n}`, capacity: 4 } });
    const dish = await prisma.menuItem.create({ data: { restaurantId, name: "Appam", price: 100 } });
    const startAt = new Date(Math.ceil((Date.now() + 5 * 60_000) / 1_800_000) * 1_800_000);
    const guest = await user("CUSTOMER");
    const booked = await createReservation({ restaurantId, customerId: guest.id, partySize: 2, startAt });
    const res = await prisma.reservation.create({ data: { customerId: guest.id, restaurantId, tableId: table.id, partySize: 2, startAt: new Date(startAt.getTime() + 3 * 3_600_000), endAt: new Date(startAt.getTime() + 4 * 3_600_000) } });
    const preorder = await createPreorder(res.id, guest.id, [{ menuItemId: dish.id, quantity: 1 }], null);
    const pay = await startCheckout(res.id, guest);
    const scan = await lookupPass("SD-ABC123", "MANUAL", owner, restaurantId);
    const checkIn = await confirmCheckIn(res.id, "MANUAL", owner, restaurantId);
    return { booked, preorder, pay, scan: scan.state, checkIn: checkIn.state, res, guest };
  }

  it("refuses bookings, pre-orders, payments and check-in for a draft", async () => {
    const x = await ready();
    const r = await tryEverything(x.restaurantId, x.owner);
    expect(r.booked.ok).toBe(false);
    expect(r.preorder).toMatchObject({ ok: false, error: expect.stringMatching(/not taking pre-orders/) });
    expect(r.pay).toMatchObject({ ok: false, error: expect.stringMatching(/cannot take online payments/) });
    expect([r.scan, r.checkIn]).toEqual(["NOT_VERIFIED", "NOT_VERIFIED"]);
  });

  it("stops them again on suspension, still lets guests cancel, and never restores the badge by itself", async () => {
    const x = await verified();
    const { lookupPass } = await import("../src/lib/services/checkin");
    expect((await lookupPass("SD-ABC123", "MANUAL", x.owner, x.restaurantId)).state).toBe("INVALID"); // allowed to look up
    expect((await v.decide(admin, x.app.id, "SUSPEND", { reason: "Licence withdrawn" })).ok).toBe(true);
    expect(await status(x.app)).toMatchObject({ status: "SUSPENDED", restaurant: { status: "SUSPENDED", verifiedAt: null } });
    const r = await tryEverything(x.restaurantId, x.owner);
    expect([r.booked.ok, r.preorder.ok, r.pay.ok]).toEqual([false, false, false]);
    expect([r.scan, r.checkIn]).toEqual(["NOT_VERIFIED", "NOT_VERIFIED"]);
    const { cancelReservation } = await import("../src/lib/services/reservations");
    expect((await cancelReservation(r.res.id, r.guest)).ok).toBe(true);
    await v.decide(admin, x.app.id, "REINSTATE", { reason: "Licence restored" });
    expect(await status(x.app)).toMatchObject({ status: "UNDER_REVIEW", restaurant: { status: "PENDING", verifiedAt: null } });
  });

  it("revokes verification and hides the listing", async () => {
    const x = await verified();
    await v.decide(admin, x.app.id, "REVOKE", { reason: "Ownership changed" });
    expect(await status(x.app)).toMatchObject({ status: "INFO_REQUIRED", restaurant: { status: "PENDING", verifiedAt: null } });
  });

  it("keeps the database from holding a badge on a hidden listing", async () => {
    const x = await ready();
    await expect(prisma.restaurant.update({ where: { id: x.restaurantId }, data: { verifiedAt: new Date() } })).rejects.toThrow();
  });
});

describe("restaurants listed before verification", () => {
  it("stay listed without a badge while they apply, then earn it", async () => {
    const owner = await user("PARTNER", { emailVerifiedAt: new Date() });
    const r = await prisma.restaurant.create({ data: { ownerId: owner.id, name: "Old Place", area: "Kochi", status: "APPROVED", listedBeforeVerification: true } });
    const app = await v.ensureApplication(owner);
    expect(app).toMatchObject({ status: "NOT_SUBMITTED", restaurantId: r.id, name: "Old Place" });
    await prisma.partnerApplication.update({ where: { id: app.id }, data: { designation: "OWNER" } });
    await v.saveRestaurantStep(owner, details("Renamed Place"));
    expect((await status(app)).restaurant).toMatchObject({ status: "APPROVED", name: "Old Place", verifiedAt: null });
    await upload(owner);
    await upload(owner, { kind: "OWNERSHIP", number: "", expiresOn: "" });
    await v.setNotApplicable(owner, "TRADE_LICENCE", "Not issued yet");
    await v.setNotApplicable(owner, "GSTIN", "Below the limit");
    expect(await v.submitApplication(owner, true)).toMatchObject({ ok: true });
    expect((await status(app)).restaurant).toMatchObject({ status: "APPROVED", verifiedAt: null });
    await v.decide(admin, app.id, "START_REVIEW");
    await v.decide(admin, app.id, "APPROVE", { duplicatesChecked: true });
    const s = await status(app);
    expect(s.restaurant).toMatchObject({ status: "APPROVED", name: "Renamed Place" });
    expect(s.restaurant!.verifiedAt).not.toBeNull();
  });
});

describe("email codes", () => {
  const lastCode = () => /Code: (\d{6})/.exec(mail.at(-1)!.text)![1];
  const fresh = (u: User) => prisma.user.findUniqueOrThrow({ where: { id: u.id } });

  it("never verifies without a real email, stores only a hash, and limits resends", async () => {
    const u = await user("PARTNER");
    state.email = false;
    expect(await codes.sendEmailCode(u)).toMatchObject({ ok: false, error: expect.stringMatching(/not available/) });
    expect(await prisma.contactCode.count({ where: { userId: u.id } })).toBe(0);
    state.email = true;
    expect((await codes.sendEmailCode(u)).ok).toBe(true);
    const row = await prisma.contactCode.findFirstOrThrow({ where: { userId: u.id } });
    expect(row.codeHash).not.toContain(lastCode());
    expect(await codes.sendEmailCode(u)).toMatchObject({ ok: false, error: expect.stringMatching(/wait/) });
    expect((await codes.confirmEmailCode(u, lastCode())).ok).toBe(true);
    expect((await fresh(u)).emailVerifiedAt).not.toBeNull();
  });

  it("stops guessing, expires, and works for one account only", async () => {
    const [u, w] = [await user("PARTNER"), await user("PARTNER")];
    await codes.sendEmailCode(u);
    const code = lastCode();
    await codes.sendEmailCode(w);
    if (lastCode() !== code) expect((await codes.confirmEmailCode(w, code)).ok).toBe(false);
    const wrong = code === "000000" ? "111111" : "000000";
    await Promise.all(Array.from({ length: 8 }, () => codes.confirmEmailCode(u, wrong)));
    expect(await codes.confirmEmailCode(u, code)).toMatchObject({ ok: false, error: expect.stringMatching(/Too many/) });
    await prisma.contactCode.updateMany({ where: { userId: u.id }, data: { attempts: 0, expiresAt: new Date(Date.now() - 1000) } });
    expect(await codes.confirmEmailCode(u, code)).toMatchObject({ ok: false, error: expect.stringMatching(/expired/) });
    expect((await fresh(u)).emailVerifiedAt).toBeNull();
  });
});

describe("daily upkeep", () => {
  it("reminds once per stage about expiring documents without suspending", async () => {
    const x = await verified();
    await prisma.partnerDocument.updateMany({ where: { applicationId: x.app.id, kind: "FSSAI" }, data: { expiresOn: new Date(Date.now() + 5 * DAY) } });
    const count = () => prisma.notification.count({ where: { userId: x.owner.id, title: { contains: "document" } } });
    await Promise.all([v.runDailyUpkeep(), v.runDailyUpkeep()]);
    expect(await count()).toBe(1);
    await v.runDailyUpkeep(new Date(Date.now() + 6 * DAY));
    expect(await count()).toBe(2);
    expect((await status(x.app)).restaurant!.status).toBe("APPROVED");
  });

  it("deletes files of old rejected applications but keeps the history", async () => {
    const x = await ready();
    await v.submitApplication(x.owner, true);
    await v.decide(admin, x.app.id, "START_REVIEW");
    await v.decide(admin, x.app.id, "REJECT", { reason: "Not genuine" });
    const paths = (await prisma.partnerDocument.findMany({ where: { applicationId: x.app.id } })).map((d) => `partner-documents/${d.path}`);
    await v.runDailyUpkeep(new Date(Date.now() + 20 * DAY));
    expect(paths.every((p) => files.has(p))).toBe(true);
    await v.runDailyUpkeep(new Date(Date.now() + 91 * DAY));
    expect(paths.some((p) => files.has(p))).toBe(false);
    expect(await prisma.verificationEvent.count({ where: { applicationId: x.app.id } })).toBe(3);
  });

  it("keeps the cron address closed without the secret", async () => {
    const { GET } = await import("../src/app/api/cron/verification/route");
    const call = (h?: string) => GET(new Request("https://app.test", { headers: h ? { authorization: h } : {} }));
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect((await call("Bearer cron-secret-for-tests")).status).toBe(200);
  });
});

it("keeps every new table out of the public API", async () => {
  const rows = await prisma.$queryRaw<{ relname: string }[]>`SELECT relname::text FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND NOT relrowsecurity AND relname <> '_prisma_migrations'`;
  expect(rows).toEqual([]);
});
