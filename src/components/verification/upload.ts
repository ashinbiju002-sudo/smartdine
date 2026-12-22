"use client";

/** Posts a form with upload progress, which fetch cannot report. */
export function postFile(url: string, form: FormData, onProgress: (pct: number) => void): Promise<{ ok: boolean; error: string }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.responseType = "json";
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => {
      const ok = x.status >= 200 && x.status < 300;
      const error = (x.response as { error?: string } | null)?.error ?? (x.status === 413 ? "The file is larger than 4 MB." : "The upload failed. Please try again.");
      resolve({ ok, error: ok ? "" : error });
    };
    x.onerror = () => resolve({ ok: false, error: "The upload failed. Check your connection and try again." });
    x.send(form);
  });
}

export const MAX_BYTES = 4 * 1024 * 1024;
export const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
