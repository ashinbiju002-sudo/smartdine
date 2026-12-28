import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: Array<{ to: string; subject: string; text: string; html: string }> = [];
const findUnique = vi.fn();
const findAdmins = vi.fn();

vi.mock("../src/lib/db", () => ({ prisma: { reservation: { findUnique: (...a: unknown[]) => findUnique(...a) }, user: { findMany: (...a: unknown[]) => findAdmins(...a) } } }));
vi.mock("../src/lib/email", async (orig) => ({
  ...(await orig<typeof import("../src/lib/email")>()),
  sendEmail: async (m: (typeof sent)[number]) => {
    sent.push(m);
    return true;
  },
}));

const { deliverable } = await import("../src/lib/email");
const { sendBookingEmails } = await import("../src/lib/services/bookingEmails");

const reservation = {
  id: "res123",
  startAt: new Date(2026, 11, 24, 19, 30),
  partySize: 4,
  notes: "Window seat <please>",
  source: "AUTOPILOT",
  customer: { name: "Anjali Nair", email: "anjali@example.com", phone: "+91 98470 00000" },
  table: { label: "T4" },
  restaurant: {
    name: "Malabar Spice House",
    address: "MG Road",
    area: "Kakkanad",
    cancelCutoffMin: 60,
    owner: { name: "Rahul Menon", email: "owner@example.com" },
  },
};

describe("booking emails", () => {
  beforeEach(() => {
    sent.length = 0;
    findUnique.mockReset();
    findAdmins.mockReset().mockResolvedValue([{ name: "Asha Admin", email: "admin@example.com" }]);
  });

  it("emails the diner a confirmation, and the restaurant owner and administrators a notice", async () => {
    findUnique.mockResolvedValue(reservation);
    await sendBookingEmails("res123");
    expect(sent).toHaveLength(3);

    const diner = sent.find((m) => m.to === "anjali@example.com")!;
    expect(diner.subject).toMatch(/^Booking confirmed: Malabar Spice House/);
    expect(diner.text).toContain("Party: 4 guests");
    expect(diner.text).toContain("Table: T4");
    expect(diner.text).toContain("Address: MG Road, Kakkanad");
    expect(diner.text).toContain("up to 60 minutes before");
    expect(diner.text).toContain("/reservations/res123");

    const owner = sent.find((m) => m.to === "owner@example.com")!;
    expect(owner.subject).toMatch(/^New reservation: party of 4/);
    expect(owner.text).toContain("Guest: Anjali Nair");
    expect(owner.text).toContain("Phone: +91 98470 00000");
    expect(owner.text).toContain("Booked via: Autopilot meal plan");
    expect(owner.text).toContain("/partner/reservations");

    const admin = sent.find((m) => m.to === "admin@example.com")!;
    expect(admin.subject).toMatch(/^New booking at Malabar Spice House: party of 4/);
    expect(admin.text).toContain("Email: anjali@example.com");
    expect(admin.text).toContain("/admin/reservations");
    expect(findAdmins.mock.calls[0][0].where).toEqual({ role: "ADMIN", status: "ACTIVE" });
    for (const m of sent) expect(m.html).toContain("cid:logo@smartdine");
  });

  it("escapes guest-entered text in the HTML", async () => {
    findUnique.mockResolvedValue(reservation);
    await sendBookingEmails("res123");
    // Notes may hold health details: the administrators' copy leaves them out.
    expect(sent.find((m) => m.to === "admin@example.com")!.html).not.toContain("Window seat");
    for (const m of sent.filter((x) => x.to !== "admin@example.com")) {
      expect(m.html).not.toContain("<please>");
      expect(m.html).toContain("Window seat &lt;please&gt;");
    }
  });

  it("sends one email to an owner who is also an administrator", async () => {
    findUnique.mockResolvedValue(reservation);
    findAdmins.mockResolvedValue([{ name: "Rahul Menon", email: "owner@example.com" }]);
    await sendBookingEmails("res123");
    expect(sent.filter((m) => m.to === "owner@example.com")).toHaveLength(1);
  });

  it("skips addresses that can never receive mail", () => {
    expect(deliverable("owner.bean@smartdine.local")).toBe(false);
    expect(deliverable("someone@gmail.com")).toBe(true);
    expect(deliverable("someone@localfood.in")).toBe(true);
  });

  it("does nothing for a missing reservation and never throws on a database error", async () => {
    findUnique.mockResolvedValue(null);
    await sendBookingEmails("nope");
    findUnique.mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendBookingEmails("res123")).resolves.toBeUndefined();
    spy.mockRestore();
    expect(sent).toHaveLength(0);
  });
});
