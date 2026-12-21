import { describe, expect, it } from "vitest";
import { safeImageUrl, safePath } from "@/lib/safe";

describe("safePath (open-redirect guard)", () => {
  it("keeps same-site paths", () => {
    expect(safePath("/dashboard?x=1", "/")).toBe("/dashboard?x=1");
  });
  it("rejects external and ambiguous targets", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "dashboard", "/a\nb", ""]) {
      expect(safePath(bad, "/home")).toBe("/home");
    }
  });
});

describe("safeImageUrl", () => {
  it("accepts local images and https URLs", () => {
    expect(safeImageUrl("/images/r-malabar.jpg")).toBe("/images/r-malabar.jpg");
    expect(safeImageUrl("https://images.example.com/a.jpg")).toBe("https://images.example.com/a.jpg");
    expect(safeImageUrl("")).toBe("");
  });
  it("rejects other schemes and traversal", () => {
    expect(safeImageUrl("http://x.com/a.jpg")).toBeNull();
    expect(safeImageUrl("javascript:alert(1)")).toBeNull();
    expect(safeImageUrl("/images/../.env")).toBeNull();
    expect(safeImageUrl("/etc/passwd")).toBeNull();
  });
});
