"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DropZone } from "./DropZone";
import { MAX_BYTES, postFile } from "./upload";

export function PhotoUpload({ room, disabled }: { room: number; disabled?: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function add(files: File[]) {
    setError("");
    const list = files.slice(0, room);
    const problems: string[] = [];
    let added = 0;
    for (const [i, f] of list.entries()) {
      if (f.size > MAX_BYTES) {
        problems.push(`${f.name} is larger than 4 MB.`);
        continue;
      }
      const form = new FormData();
      form.set("file", f);
      const label = list.length > 1 ? `Uploading ${i + 1} of ${list.length}` : "Uploading";
      setNote(label);
      const r = await postFile("/api/partner/photos", form, (p) => setNote(p < 100 ? `${label}, ${p}%` : "Checking photo…"));
      if (r.ok) added++;
      else problems.push(`${f.name}: ${r.error}`);
    }
    if (files.length > room) problems.push(`Only ${room} more ${room === 1 ? "photo fits" : "photos fit"}.`);
    setNote("");
    setError(problems.join(" "));
    if (added) router.refresh();
  }

  return (
    <>
      <DropZone accept=".jpg,.jpeg,.png,.webp" multiple label={note || "Add photos or drop them here"} hint="JPG, PNG or WebP, up to 4 MB each. The first photo is the cover." disabled={disabled || note !== ""} onFiles={add} />
      <p className="sr-only" role="status">{note}</p>
      {error ? <p className="vf-error" role="alert">{error}</p> : null}
    </>
  );
}
