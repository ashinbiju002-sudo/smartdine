// Checks on uploaded files. The browser's file name and type are never trusted: the content decides.
import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { fail, ok, type Result } from "./result";

/** Below Vercel's 4.5 MB request limit, with room for the form around the file. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export interface CleanFile {
  data: Buffer;
  mime: "application/pdf" | "image/jpeg";
  ext: "pdf" | "jpg";
}

function imageKind(b: Buffer): boolean {
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp = b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
  return jpeg || png || webp;
}

/** Decodes and re-encodes the picture. Location data, appended payloads and malformed parts do not survive. */
async function cleanImage(b: Buffer, maxSide: number): Promise<Result<CleanFile>> {
  try {
    const data = await sharp(b, { limitInputPixels: 50_000_000, failOn: "error" })
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 84 })
      .toBuffer();
    return ok({ data, mime: "image/jpeg", ext: "jpg" });
  } catch {
    return fail("This image could not be read. Try saving it again as a JPG or PNG.");
  }
}

const RISKY = /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA|ImportData|SubmitForm)(?![A-Za-z])/;
// PDF names can hide letters as #4A.
const unescapeNames = (s: string) => s.replace(/#([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

function checkPdf(b: Buffer): string | null {
  const text = b.toString("latin1");
  if (!text.slice(-2048).includes("%%EOF")) return "This PDF is incomplete. Export or scan it again.";
  const parts: string[] = [];
  let outside = "";
  let last = 0;
  let total = 0;
  const stream = /stream\r?\n/g;
  for (let m = stream.exec(text); m; m = stream.exec(text)) {
    const start = m.index + m[0].length;
    const end = text.indexOf("endstream", start);
    if (end < 0) break;
    const head = text.slice(Math.max(last, m.index - 600), m.index);
    outside += text.slice(last, m.index);
    // Object streams can hold compressed dictionaries, which is where scripts hide.
    if (/\/ObjStm/.test(unescapeNames(head.slice(head.lastIndexOf(" obj"))))) {
      try {
        const raw = inflateSync(b.subarray(start, end), { maxOutputLength: 8 * 1024 * 1024 });
        total += raw.length;
        if (total > 32 * 1024 * 1024) return "This PDF is too complex to check. Print it to a new PDF and upload that.";
        parts.push(raw.toString("latin1"));
      } catch {
        return "This PDF could not be checked. Print it to a new PDF and upload that.";
      }
    }
    last = end + 9;
    stream.lastIndex = last;
  }
  parts.push(outside + text.slice(last));
  const all = parts.map(unescapeNames);
  if (all.some((p) => /\/Encrypt(?![A-Za-z])/.test(p))) return "This PDF is password protected. Upload a copy without a password.";
  if (all.some((p) => RISKY.test(p))) return "This PDF contains scripts, forms that send data or attached files. Print it to a new PDF and upload that.";
  return null;
}

export async function checkDocument(b: Buffer): Promise<Result<CleanFile>> {
  if (b.length === 0) return fail("The file is empty.");
  if (b.length > MAX_UPLOAD_BYTES) return fail("The file is larger than 4 MB. Scan at a lower quality or split it.");
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") {
    const problem = checkPdf(b);
    return problem ? fail(problem) : ok({ data: b, mime: "application/pdf", ext: "pdf" });
  }
  if (imageKind(b)) return cleanImage(b, 2600);
  return fail("Upload a PDF, JPG, PNG or WebP file.");
}

export async function checkPhoto(b: Buffer): Promise<Result<CleanFile>> {
  if (b.length === 0) return fail("The file is empty.");
  if (b.length > MAX_UPLOAD_BYTES) return fail("The photo is larger than 4 MB.");
  return imageKind(b) ? cleanImage(b, 1800) : fail("Upload a JPG, PNG or WebP photo.");
}

/** Display name only: no paths or control characters. The stored path never uses it. */
export function displayName(name: string): string {
  return name.replace(/^.*[\\/]/, "").replace(/[\u0000-\u001f<>"]/g, "").trim().slice(0, 100) || "document";
}
