import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: Array<{ to: string; subject: string; text: string; html: string }> = [];
const findUnique = vi.fn();

vi.mock("../src/lib/db", () => ({ prisma: { reservation: { findUnique: (...a: unknown[]) => findUnique(...a) } } }));
vi.mock("../src/lib/email", async (orig) => ({
  ...(await orig<typeof import("../src/lib/email")>()),
  sendEmail: async (m: (typeof sent)[number]) => {
    sent.push(m);
    return true;
  },
}));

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
  });

  it("emails the diner a confirmation and the restaurant owner a new-reservation notice", async () => {
    findUnique.mockResolvedValue(reservation);
    await sendBookingEmails("res123");
    expect(sent).toHaveLength(2);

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
  });

  it("escapes guest-entered text in the HTML", async () => {
    findUnique.mockResolvedValue(reservation);
    await sendBookingEmails("res123");
    for (const m of sent) {
      expect(m.html).not.toContain("<please>");
      expect(m.html).toContain("Window seat &lt;please&gt;");
    }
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
