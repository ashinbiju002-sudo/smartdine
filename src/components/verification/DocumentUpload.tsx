"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "../Icon";
import { DropZone } from "./DropZone";
import { fmtSize, MAX_BYTES, postFile } from "./upload";

/** Pick or drop a file, check the preview, add its number and expiry, then upload. */
export function DocumentUpload({ kind, numberLabel, number = "", expiry, disabled, replacing }: { kind: string; numberLabel?: string; number?: string; expiry: "required" | "optional" | "none"; disabled?: boolean; replacing?: boolean }) {
  const router = useRouter();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function pick([f]: File[]) {
    setError("");
    if (f.size > MAX_BYTES) return setError("The file is larger than 4 MB. Scan at a lower quality or split it.");
    if (!/\.(pdf|jpe?g|png|webp)$/i.test(f.name)) return setError("Choose a PDF, JPG, PNG or WebP file.");
    setFile(f);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) return;
    const form = new FormData(e.currentTarget);
    form.set("kind", kind);
    form.set("file", file);
    setError("");
    setPct(0);
    const r = await postFile("/api/partner/documents", form, setPct);
    setPct(null);
    if (!r.ok) return setError(r.error);
    setFile(null);
    router.refresh();
  }

  if (!file) {
    return (
      <>
        <DropZone accept=".pdf,.jpg,.jpeg,.png,.webp" label={replacing ? "Choose a replacement" : "Choose a file or drop it here"} hint="PDF, JPG, PNG or WebP, up to 4 MB" disabled={disabled} onFiles={pick} />
        {error ? <p className="vf-error" role="alert">{error}</p> : null}
      </>
    );
  }
  const busy = pct !== null;
  return (
    <form onSubmit={submit} className="vf-pending">
      <div className="vf-file">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Preview of the selected file" className="vf-thumb" />
        ) : (
          <span className="vf-thumb is-pdf" aria-hidden><Icon name="receipt" /></span>
        )}
        <span className="grow"><strong>{file.name}</strong><small>{fmtSize(file.size)}, not uploaded yet</small></span>
      </div>
      {numberLabel || expiry !== "none" ? (
        <div className="form-grid">
          {numberLabel ? (
            <div className="field">
              <label htmlFor={`${id}n`}>{numberLabel}</label>
              <input id={`${id}n`} name="number" type="text" required maxLength={40} defaultValue={number} autoComplete="off" />
            </div>
          ) : null}
          {expiry !== "none" ? (
            <div className="field">
              <label htmlFor={`${id}e`}>Valid until{expiry === "optional" ? " (if shown)" : ""}</label>
              <input id={`${id}e`} name="expiresOn" type="date" required={expiry === "required"} />
            </div>
          ) : null}
        </div>
      ) : null}
      {error ? <p className="vf-error" role="alert">{error}</p> : null}
      {busy ? <progress max={100} value={pct} aria-label="Upload progress">{pct}%</progress> : null}
      <div className="row-tight">
        <button className="btn" type="submit" disabled={busy} aria-busy={busy || undefined}>{busy ? (pct < 100 ? `Uploading ${pct}%` : "Checking file…") : "Upload document"}</button>
        <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => { setFile(null); setError(""); }}>Choose another</button>
      </div>
    </form>
  );
}
