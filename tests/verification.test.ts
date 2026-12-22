import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { deflateSync } from "node:zlib";
import { adminTransition, canEdit, documentProblems, isVerified, listingStatusFor, normaliseMobile, reminderDue, validContactNumber, validFssai, validGstin, VERIFICATION_STATUSES } from "../src/lib/logic/verification";
import { checkDocument, checkPhoto, displayName, MAX_UPLOAD_BYTES } from "../src/lib/uploads";
import { sameOrigin } from "../src/lib/sameOrigin";

const DAY = 86_400_000;
const pdf = (body: string | Buffer) => Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from(body as string, "latin1"), Buffer.from("\n%%EOF\n")]);

describe("verification rules", () => {
  it("lets only a review lead to Verified", () => {
    for (const s of VERIFICATION_STATUSES) expect(Boolean(adminTransition("APPROVE", s))).toBe(s === "UNDER_REVIEW");
    expect(adminTransition("REINSTATE", "SUSPENDED")?.to).toBe("UNDER_REVIEW");
  });
  it("lists a new restaurant only when verified, and keeps earlier listings", () => {
    for (const s of VERIFICATION_STATUSES) expect(listingStatusFor(s, false) === "APPROVED").toBe(s === "VERIFIED");
    expect(listingStatusFor("PENDING", true)).toBe("APPROVED");
    expect(listingStatusFor("SUSPENDED", true)).toBe("SUSPENDED");
  });
  it("shows the badge only for an approved, verified listing", () => {
    expect(isVerified({ status: "APPROVED", verifiedAt: null })).toBe(false);
    expect(isVerified({ status: "SUSPENDED", verifiedAt: new Date() })).toBe(false);
    expect(isVerified({ status: "APPROVED", verifiedAt: new Date() })).toBe(true);
  });
  it("freezes the application during review", () => {
    expect(["PENDING", "UNDER_REVIEW", "VERIFIED", "SUSPENDED"].some(canEdit)).toBe(false);
  });
  it("checks numbers", () => {
    expect(validFssai("11223344556677")).toBe(true);
    expect(validFssai("31223344556677")).toBe(false);
    expect(validGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(validGstin("27AAPFU0939F1ZW")).toBe(false);
    expect(normaliseMobile("+91 98765-43210")).toBe("+919876543210");
    expect(normaliseMobile("098765 43210")).toBe("+919876543210");
    expect(normaliseMobile("12345 67890")).toBeNull();
    expect(validContactNumber("0484 234 5678")).toBe(true);
    expect(validContactNumber("12345")).toBe(false);
  });
  it("lists missing, expired and requested documents", () => {
    const na = { FSSAI: "none yet", TRADE_LICENCE: "none", GSTIN: "small" };
    expect(documentProblems([], {}, [])).toHaveLength(4);
    expect(documentProblems([{ kind: "OWNERSHIP", status: "PENDING", expiresOn: null }], na, [])).toEqual([]);
    expect(documentProblems([{ kind: "OWNERSHIP", status: "PENDING", expiresOn: null }], na, ["GSTIN"])[0]).toMatch(/^Add: GST/);
    expect(documentProblems([{ kind: "OWNERSHIP", status: "PENDING", expiresOn: new Date(Date.now() - DAY) }], na, [])[0]).toMatch(/expired/);
    expect(documentProblems([{ kind: "OWNERSHIP", status: "REPLACE", expiresOn: null }], na, [])[0]).toMatch(/^Replace/);
  });
  it("sends each expiry reminder once", () => {
    const now = new Date("2027-01-01T00:00:00Z");
    const at = (d: number) => new Date(now.getTime() + d * DAY);
    expect(reminderDue(at(31), null, now)).toBeNull();
    expect(reminderDue(at(30), null, now)).toBe(30);
    expect(reminderDue(at(20), 30, now)).toBeNull();
    expect(reminderDue(at(7), 30, now)).toBe(7);
    expect(reminderDue(at(-1), 7, now)).toBe(0);
    expect(reminderDue(at(-1), 0, now)).toBeNull();
  });
});

describe("upload checks", () => {
  it("accepts a plain PDF unchanged", async () => {
    const b = pdf("1 0 obj <</Type /Catalog>> endobj");
    const r = await checkDocument(b);
    expect(r.ok && r.value.data.equals(b)).toBe(true);
  });
  it.each([
    ["scripts", pdf("1 0 obj <</OpenAction <</S /JavaScript /JS (app.alert(1))>>>> endobj"), /scripts/],
    ["hidden script names", pdf("1 0 obj <</S /J#61vaScript>> endobj"), /scripts/],
    ["attachments", pdf("1 0 obj <</EmbeddedFiles 2 0 R>> endobj"), /attached/],
    ["passwords", pdf("trailer <</Encrypt 5 0 R>>"), /password/],
    ["truncated files", Buffer.from("%PDF-1.7\n1 0 obj"), /incomplete/],
    ["HTML named as PDF", Buffer.from("<html><script>alert(1)</script></html>"), /Upload a PDF/],
    ["SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), /Upload a PDF/],
    ["programs", Buffer.from("MZ\x90\x00rest"), /Upload a PDF/],
    ["broken images", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), /could not be read/],
    ["oversized files", Buffer.alloc(MAX_UPLOAD_BYTES + 1), /4 MB/],
    ["empty files", Buffer.alloc(0), /empty/],
  ])("refuses %s", async (_n, b, message) => {
    const r = await checkDocument(b);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(message);
  });
  it("finds scripts inside compressed object streams", async () => {
    const z = deflateSync(Buffer.from("<</S /JavaScript /JS (x)>>"));
    const r = await checkDocument(pdf(Buffer.concat([Buffer.from(`4 0 obj <</Type /ObjStm /Length ${z.length}>> stream\n`), z, Buffer.from("\nendstream endobj")]).toString("latin1")));
    expect(!r.ok && r.error).toMatch(/scripts/);
  });
  it("re-encodes images, dropping metadata and appended data", async () => {
    const jpg = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#b4502b" } }).withExif({ IFD0: { Copyright: "secret-place" } }).jpeg().toBuffer();
    const r = await checkPhoto(Buffer.concat([jpg, Buffer.from("<script>alert(1)</script>")]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.data.includes("<script>")).toBe(false);
    expect((await sharp(r.value.data).metadata()).exif).toBeUndefined();
  });
  it("keeps only a safe display name", () => {
    expect(displayName("C:\\x\\..\\<b>licence\".pdf")).toBe("blicence.pdf");
  });
  it("accepts posts from our own pages only", () => {
    const req = (h: Record<string, string>) => new Request("https://app.test/api", { method: "POST", headers: h });
    expect(sameOrigin(req({ origin: "https://app.test", "x-forwarded-host": "app.test" }))).toBe(true);
    expect(sameOrigin(req({ origin: "https://evil.test", "x-forwarded-host": "app.test" }))).toBe(false);
    expect(sameOrigin(req({ "x-forwarded-host": "app.test" }))).toBe(false);
  });
});
