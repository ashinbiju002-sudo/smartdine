/** One CSV line. Quotes every field and neutralises spreadsheet formula injection (=, +, -, @). */
export function csvRow(values: (string | number | null | undefined)[]): string {
  return values
    .map((v) => {
      let s = v == null ? "" : String(v);
      if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    })
    .join(",");
}
