"use client";

import { useId, useState } from "react";
import { Icon } from "../Icon";

/** A file input that also takes dropped files. The input stays real, so keyboard and screen readers work. */
export function DropZone({ accept, label, hint, disabled, multiple, onFiles }: { accept: string; label: string; hint: string; disabled?: boolean; multiple?: boolean; onFiles: (files: File[]) => void }) {
  const id = useId();
  const [over, setOver] = useState(false);
  return (
    <label
      htmlFor={id}
      className={`vf-drop${over ? " is-over" : ""}${disabled ? " is-disabled" : ""}`}
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled && e.dataTransfer.files.length) onFiles(Array.from(e.dataTransfer.files).slice(0, multiple ? 6 : 1));
      }}
    >
      <input id={id} type="file" className="sr-only" accept={accept} multiple={multiple} disabled={disabled} onChange={(e) => { if (e.target.files?.length) onFiles(Array.from(e.target.files)); e.target.value = ""; }} />
      <Icon name="plus" className="vf-drop-ic" />
      <span><strong>{label}</strong><small>{hint}</small></span>
    </label>
  );
}
