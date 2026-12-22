"use client";

import { useRef, useState } from "react";
import { Icon } from "./Icon";

export interface PassInfo {
  ref: string;
  restaurant: string;
  address: string;
  guest: string;
  date: string;
  time: string;
  party: string;
  table: string;
  food: string;
  payment: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Draws the pass as a PNG in the browser, so the QR never travels anywhere else. */
async function passImage(info: PassInfo, qr: string): Promise<Blob> {
  const W = 1080;
  const H = 1700;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const display = v("--font-display");
  const body = v("--font");
  const mono = v("--mono");
  await Promise.all([`600 64px ${display}`, `500 34px ${body}`, `500 40px ${mono}`].map((f) => document.fonts.load(f).catch(() => [])));

  const fit = (text: string, font: (px: number) => string, px: number, max: number) => {
    let size = px;
    c.font = font(size);
    while (c.measureText(text).width > max && size > 24) c.font = font(--size);
    let out = text;
    while (c.measureText(out).width > max && out.length > 1) out = `${out.slice(0, -2).trimEnd()}…`;
    return out;
  };

  c.fillStyle = "#fffcf8";
  c.fillRect(0, 0, W, H);
  c.fillStyle = "#2e1d18";
  c.fillRect(0, 0, W, 330);
  c.fillStyle = "#f4e3d5";
  c.font = `600 36px ${display}`;
  c.fillText("SmartDine", 80, 96);
  c.fillStyle = "#ffffff";
  c.fillText(fit(info.restaurant, (p) => `600 ${p}px ${display}`, 68, W - 160), 80, 200);
  c.fillStyle = "#d9cbbe";
  c.fillText(fit(info.address, (p) => `400 ${p}px ${body}`, 32, W - 160), 80, 262);

  const img = await loadImage(qr);
  c.drawImage(img, (W - 640) / 2, 370, 640, 640);
  c.textAlign = "center";
  c.fillStyle = "#302520";
  c.font = `500 52px ${mono}`;
  c.fillText(info.ref, W / 2, 1076);
  c.textAlign = "left";

  c.strokeStyle = "#d9cbbe";
  c.lineWidth = 3;
  c.setLineDash([14, 12]);
  c.beginPath();
  c.moveTo(80, 1130);
  c.lineTo(W - 80, 1130);
  c.stroke();

  const cells: [string, string][] = [
    ["Guest", info.guest],
    ["Date", info.date],
    ["Time", info.time],
    ["Party", info.party],
    ["Table", info.table],
    ["Food", info.food],
  ];
  cells.forEach(([label, value], i) => {
    const x = i % 2 ? W / 2 + 20 : 80;
    const y = 1196 + Math.floor(i / 2) * 128;
    c.fillStyle = "#76665b";
    c.font = `400 28px ${body}`;
    c.fillText(label, x, y);
    c.fillStyle = "#302520";
    c.fillText(fit(value, (p) => `600 ${p}px ${body}`, 38, W / 2 - 110), x, y + 48);
  });
  c.fillStyle = "#76665b";
  c.fillText(fit(info.payment, (p) => `400 ${p}px ${body}`, 30, W - 160), 80, 1610);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"));
}

/** The scannable part of the digital ticket, with full screen, download and share. */
export function BookingPass({ info, qr }: { info: PassInfo; qr: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    setNote("");
    try {
      const url = URL.createObjectURL(await passImage(info, qr));
      const a = document.createElement("a");
      a.href = url;
      a.download = `smartdine-pass-${info.ref}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote("Pass downloaded");
    } catch {
      setNote("The pass could not be saved. Use full screen or print instead");
    } finally {
      setBusy(false);
    }
  }

  // Details only. Whoever holds the QR can present it, so it is never part of what is shared.
  async function share() {
    const text = `Table at ${info.restaurant}, ${info.date}, ${info.time}. ${info.party}. Booking ${info.ref}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Table at ${info.restaurant}`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNote("Booking details copied");
    } catch (err) {
      if ((err as Error).name !== "AbortError") setNote("Sharing is not available in this browser");
    }
  }

  return (
    <div className="pass-qr">
      <button type="button" className="pass-code" onClick={() => dialog.current?.showModal()} aria-label="Show QR code full screen">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt={`Check-in QR code for booking ${info.ref}`} width={184} height={184} />
      </button>
      <div className="pass-side">
        <h2>Show this code when you arrive</h2>
        <p>Staff scan it to find your table{info.food === "Order at the table" ? "" : " and pre-order"}. It works once, for this booking only.</p>
        <div className="row no-print">
          <button type="button" className="btn btn-sm" onClick={() => dialog.current?.showModal()}>
            <Icon name="expand" /> Full screen
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={download} disabled={busy} aria-busy={busy || undefined}>
            <Icon name="download" /> {busy ? "Preparing…" : "Download pass"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={share}>
            <Icon name="share" /> Share booking
          </button>
        </div>
        <p className="pass-note" role="status">
          {note}
        </p>
      </div>
      <dialog ref={dialog} className="pass-full" aria-label={`QR code for booking ${info.ref}`} onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="pass-full-in">
          <strong>{info.restaurant}</strong>
          <span>
            {info.date}, {info.time}
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={`Check-in QR code for booking ${info.ref}`} />
          <span className="ref">{info.ref}</span>
          <button type="button" className="btn btn-ghost" onClick={() => dialog.current?.close()} autoFocus>
            Close
          </button>
        </div>
      </dialog>
    </div>
  );
}
