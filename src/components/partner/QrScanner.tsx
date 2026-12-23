"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { useRouter } from "next/navigation";
import jsQR from "jsqr";
import { confirmCheckInAction, lookupPassAction, seatFromScannerAction } from "@/app/actions/partner";
import type { ScanBooking, ScanMethod, ScanResult, ScanState } from "@/lib/services/checkin";
import { COURSE_LABELS, DIET_LABELS, inr } from "@/lib/format";
import { Icon } from "../Icon";
import { DietMark, StatusBadge } from "../ui";

type CameraState = "starting" | "live" | "denied" | "missing" | "insecure" | "busy";
type View =
  | { kind: "scan" }
  | { kind: "checking" }
  | { kind: "network"; retry: () => void }
  | { kind: "unreadable" }
  | { kind: "result"; result: ScanResult; method: ScanMethod; done: boolean };

const CAMERA_TEXT: Record<Exclude<CameraState, "starting" | "live">, { title: string; text: string }> = {
  denied: { title: "Camera permission denied", text: "Allow the camera for this site in the browser's address bar or site settings, then try again. You can also upload an image or enter the booking reference." },
  missing: { title: "No camera found", text: "Connect a camera, upload an image of the code, or enter the booking reference." },
  insecure: { title: "The camera needs a secure address", text: "Browsers only open the camera on https:// addresses or localhost. Upload an image or enter the booking reference here." },
  busy: { title: "The camera could not start", text: "Another app may be using it. Close that app and try again." },
};

const RESULT_TEXT: Record<ScanState, { title: string; text: string; tone: "ok" | "warn" | "bad"; icon: string }> = {
  VALID: { title: "Valid reservation", text: "Check the details with the guest, then confirm their arrival.", tone: "ok", icon: "checkCircle" },
  ALREADY_CHECKED_IN: { title: "Already checked in", text: "This code has been used. Nothing was changed.", tone: "warn", icon: "info" },
  CANCELLED: { title: "Reservation cancelled", text: "This booking was cancelled, so the guest has no table held. Offer a walk-in table if one is free.", tone: "bad", icon: "xCircle" },
  EXPIRED: { title: "Reservation expired", text: "The booked time has ended or the booking is closed. Offer a walk-in table if one is free.", tone: "bad", icon: "clock" },
  TOO_EARLY: { title: "Too early to check in", text: "", tone: "warn", icon: "clock" },
  WRONG_RESTAURANT: { title: "Booked at another restaurant", text: "This code is genuine but not for your restaurant. Ask the guest to check the name and address on their pass.", tone: "bad", icon: "store" },
  INVALID: { title: "Code not recognised", text: "It is not a current SmartDine code. Ask the guest to open the booking in SmartDine for the latest code, or enter the booking reference.", tone: "bad", icon: "xCircle" },
  NOT_VERIFIED: { title: "QR check-in is off", text: "It works once your restaurant is approved and listed. You can still seat guests from the reservations list.", tone: "bad", icon: "lock" },
  RATE_LIMITED: { title: "Too many failed scans", text: "Lookups are paused for a few minutes. You can still check guests in from the reservations list.", tone: "bad", icon: "alert" },
};

/** Reads a QR from an image or video frame, scaled so its longer side is at most `max` pixels. */
function readQr(source: CanvasImageSource, w: number, h: number, max: number, canvas: HTMLCanvasElement): string | null {
  const k = Math.min(1, max / Math.max(w, h));
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const c = canvas.getContext("2d", { willReadFrequently: true });
  if (!c || !canvas.width || !canvas.height) return null;
  c.drawImage(source, 0, 0, canvas.width, canvas.height);
  const px = c.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(px.data, px.width, px.height)?.data || null;
}

export function QrScanner() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [camera, setCamera] = useState<CameraState>("starting");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>({ kind: "scan" });
  const [ref, setRef] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const look = useCallback(async (input: string, method: ScanMethod) => {
    setError("");
    setView({ kind: "checking" });
    try {
      const result = await lookupPassAction(input, method);
      navigator.vibrate?.(result.state === "VALID" ? 60 : [60, 60, 60]);
      setView({ kind: "result", result, method, done: false });
      router.refresh(); // Recent scans
    } catch {
      setView({ kind: "network", retry: () => void look(input, method) });
    }
  }, [router]);

  // The camera runs only while the scan view is open and the tab is visible.
  const scanning = view.kind === "scan";
  useEffect(() => {
    if (!scanning) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const canvas = document.createElement("canvas");

    const stop = () => {
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    const tick = () => {
      const v = video.current;
      if (stopped || !stream || !v) return;
      const text = v.readyState >= 2 && v.videoWidth ? readQr(v, v.videoWidth, v.videoHeight, 640, canvas) : null;
      if (text) {
        stopped = true;
        stop();
        void look(text, "CAMERA");
        return;
      }
      timer = setTimeout(tick, 120);
    };
    const start = async () => {
      if (!window.isSecureContext) return setCamera("insecure");
      if (!navigator.mediaDevices?.getUserMedia) return setCamera("missing");
      setCamera("starting");
      try {
        const next = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }), width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (stopped || document.hidden) return next.getTracks().forEach((t) => t.stop());
        stream = next;
        const v = video.current;
        if (!v) return stop();
        v.srcObject = next;
        await v.play().catch(() => undefined);
        setCamera("live");
        // Labels are only available once permission is granted.
        const all = await navigator.mediaDevices.enumerateDevices();
        if (!stopped) setDevices(all.filter((d) => d.kind === "videoinput" && d.deviceId));
        tick();
      } catch (err) {
        if (stopped) return;
        const name = (err as DOMException).name;
        if (name === "NotAllowedError" || name === "SecurityError") {
          // Arriving by an in-app link keeps the previous page's camera policy; one full load applies this page's.
          const policy = (document as Document & { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
          if (policy && !policy.allowsFeature("camera") && !sessionStorage.getItem("sd-scan-reload")) {
            sessionStorage.setItem("sd-scan-reload", "1");
            window.location.reload();
            return;
          }
          setCamera("denied");
        } else if (name === "OverconstrainedError" && deviceId) {
          setDeviceId("");
        } else {
          setCamera(name === "NotFoundError" || name === "OverconstrainedError" ? "missing" : "busy");
        }
      }
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else if (!stream && !stopped) void start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    void start();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [scanning, deviceId, attempt, look]);

  useEffect(() => {
    if (camera === "live") sessionStorage.removeItem("sd-scan-reload");
  }, [camera]);

  // Move focus to the outcome, so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (view.kind !== "scan" && view.kind !== "checking") heading.current?.focus();
  }, [view]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setView({ kind: "checking" });
    let text: string | null = null;
    try {
      const bmp = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      // Small codes need detail, noisy photos read better reduced: try a few sizes.
      for (const max of [1000, 1800, 500]) {
        text = readQr(bmp, bmp.width, bmp.height, max, canvas);
        if (text) break;
      }
      bmp.close();
    } catch {
      text = null;
    }
    if (text) await look(text, "IMAGE");
    else setView({ kind: "unreadable" });
  }

  async function confirm(id: string, method: ScanMethod) {
    setPending(true);
    setError("");
    try {
      const r = await confirmCheckInAction(id, method);
      setView({ kind: "result", result: r, method, done: r.done });
      router.refresh();
    } catch {
      setError("No connection, so we can't tell if the check-in was saved. Try again: a guest is never checked in twice.");
    } finally {
      setPending(false);
    }
  }

  async function seat(booking: ScanBooking, current: Extract<View, { kind: "result" }>) {
    setPending(true);
    setError("");
    try {
      const r = await seatFromScannerAction(booking.id);
      if (!r.ok) setError(r.error);
      else {
        setView({ ...current, result: { ...current.result, booking: { ...booking, status: "SEATED" } } });
        router.refresh();
      }
    } catch {
      setError("No connection. The table was not updated; try again.");
    } finally {
      setPending(false);
    }
  }

  const again = () => {
    setRef("");
    setError("");
    setView({ kind: "scan" });
  };

  if (view.kind === "network" || view.kind === "unreadable") {
    const net = view.kind === "network";
    return (
      <section className="card scan-card">
        <div className="scan-verdict is-bad" role="alert">
          <Icon name={net ? "alert" : "image"} />
          <div>
            <h2 ref={heading} tabIndex={-1}>
              {net ? "No connection" : "No QR code found in that image"}
            </h2>
            <p>{net ? "The booking could not be checked. Nothing was changed." : "Use a sharp, well-lit picture that shows the whole code."}</p>
          </div>
        </div>
        <div className="scan-foot">
          {net ? (
            <button type="button" className="btn" onClick={view.retry}>
              Try again
            </button>
          ) : null}
          <button type="button" className={net ? "btn btn-ghost" : "btn"} onClick={again}>
            Back to scanner
          </button>
        </div>
      </section>
    );
  }

  if (view.kind === "result") {
    const { result, method, done } = view;
    const b = result.booking;
    const seated = b?.status === "SEATED";
    const t = done
      ? { title: seated ? `${b?.customer} is seated` : `${b?.customer} is checked in`, text: seated ? `Table ${b?.table} is now occupied.` : `Take the party to table ${b?.table}, then mark them seated.`, tone: "ok" as const, icon: "checkCircle" }
      : RESULT_TEXT[result.state];
    const text =
      result.state === "TOO_EARLY"
        ? `Check-in opens ${result.opensAt}.`
        : !done && result.state === "ALREADY_CHECKED_IN" && b?.checkedInAt
          ? `Checked in ${b.checkedInAt}${b.checkedInBy ? ` by ${b.checkedInBy}` : ""}. Nothing was changed.`
          : t.text;
    return (
      <section className="card scan-card">
        <div className={`scan-verdict is-${t.tone}`} role="status">
          <Icon name={t.icon} />
          <div>
            <h2 ref={heading} tabIndex={-1}>
              {t.title}
            </h2>
            <p>{text}</p>
          </div>
        </div>
        {b ? <BookingDetails b={b} /> : null}
        {error ? (
          <p className="scan-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="scan-foot">
          {b && result.state === "VALID" && !done ? (
            <button type="button" className="btn scan-confirm" onClick={() => confirm(b.id, method)} disabled={pending} aria-busy={pending || undefined}>
              {pending ? "Checking in…" : "Confirm check-in"}
            </button>
          ) : null}
          {b?.status === "CHECKED_IN" ? (
            <button type="button" className="btn scan-confirm" onClick={() => seat(b, view)} disabled={pending} aria-busy={pending || undefined}>
              {pending ? "Updating…" : `Mark seated at ${b.table}`}
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={again} disabled={pending}>
            {done || result.state !== "VALID" ? "Scan another" : "Cancel"}
          </button>
          {result.state === "CANCELLED" || result.state === "EXPIRED" ? (
            <ButtonLink className="btn btn-ghost" href="/partner/queue">
              Walk-in queue
            </ButtonLink>
          ) : null}
          {result.state === "RATE_LIMITED" ? (
            <ButtonLink className="btn btn-ghost" href="/partner/reservations">
              Reservations
            </ButtonLink>
          ) : null}
        </div>
      </section>
    );
  }

  const checking = view.kind === "checking";
  const problem = camera !== "starting" && camera !== "live" ? CAMERA_TEXT[camera] : null;
  return (
    <section className="card scan-card" aria-label="QR scanner">
      <div className={`scan-stage${problem ? " is-off" : ""}`}>
        {problem ? (
          <div className="scan-problem" role="alert">
            <Icon name="cameraOff" />
            <strong>{problem.title}</strong>
            <p>{problem.text}</p>
            {camera !== "insecure" ? (
              <button type="button" className="btn btn-sm" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <video ref={video} muted playsInline aria-label="Camera preview" />
            <div className={`scan-frame${camera === "live" && !checking ? " is-live" : ""}`} aria-hidden>
              <i />
            </div>
            <p className="scan-hint" role="status">
              {checking ? "Checking booking…" : camera === "live" ? "Hold the guest's QR code inside the frame" : "Starting camera…"}
            </p>
          </>
        )}
      </div>
      <div className="scan-tools">
        {devices.length > 1 ? (
          <div className="field">
            <label htmlFor="scan-cam">Camera</label>
            <select id="scan-cam" value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              <option value="">Automatic (rear if available)</option>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <form
          className="field"
          onSubmit={(e) => {
            e.preventDefault();
            if (ref.trim()) void look(ref, "MANUAL");
          }}
        >
          <label htmlFor="scan-ref">Booking reference</label>
          <div className="scan-ref">
            <input id="scan-ref" type="text" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="SD-AB12CD" maxLength={12} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            <button type="submit" className="btn btn-ghost" disabled={checking || !ref.trim()} aria-busy={checking || undefined}>
              Find booking
            </button>
          </div>
        </form>
        <label className="btn btn-ghost scan-upload">
          <Icon name="image" /> Upload QR image
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={checking}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
    </section>
  );
}

function BookingDetails({ b }: { b: ScanBooking }) {
  const diet = [b.dietType !== "ANY" ? (DIET_LABELS[b.dietType] ?? b.dietType) : "", b.dislikes.length ? `avoids ${b.dislikes.join(", ")}` : ""].filter(Boolean).join(", ");
  return (
    <div className="scan-details">
      <div className="scan-guest">
        <div>
          <strong>{b.customer}</strong>
          <span className="scan-refno">{b.ref}</span>
        </div>
        <StatusBadge status={b.status} />
      </div>
      <dl className="scan-facts">
        <div>
          <dt>Table</dt>
          <dd>{b.table}</dd>
          <small>{b.tableInfo}</small>
        </div>
        <div>
          <dt>Guests</dt>
          <dd>{b.party}</dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{b.time}</dd>
          <small>
            {b.date}
            {b.late ? `, guest reported ${b.late}` : ""}
          </small>
        </div>
      </dl>
      {b.allergies.length || diet || b.notes ? (
        <dl className="scan-requests">
          {b.allergies.length ? (
            <div className="is-allergy">
              <dt>Allergies</dt>
              <dd>{b.allergies.join(", ")}</dd>
            </div>
          ) : null}
          {diet ? (
            <div>
              <dt>Diet</dt>
              <dd>{diet}</dd>
            </div>
          ) : null}
          {b.notes ? (
            <div>
              <dt>Guest note</dt>
              <dd>{b.notes}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <h3>Pre-order</h3>
      {b.items.length ? (
        <>
          <ul className="scan-items">
            {b.items.map((i) => (
              <li key={i.id}>
                <span className="pt-num">{i.quantity}×</span>
                <span>
                  <DietMark diet={i.dietType} /> {i.name}
                  {i.member ? <small> for {i.member}</small> : null}
                  {i.customization ? <em>{i.customization}</em> : null}
                </span>
                <span className="pt-num">{inr(i.amount)}</span>
              </li>
            ))}
          </ul>
          <ul className="scan-courses">
            {b.courses.map((c) => (
              <li key={c.id}>
                <span>
                  {COURSE_LABELS[c.course] ?? c.course}, serve {c.serveAt}
                </span>
                <StatusBadge status={c.status} />
              </li>
            ))}
          </ul>
          <Link href="/partner/kitchen" className="scan-link">
            Update preparation in Kitchen <Icon name="arrowRight" />
          </Link>
        </>
      ) : (
        <p className="muted">No pre-order. The guest will order at the table.</p>
      )}

      <h3>Payment</h3>
      <dl className="scan-pay">
        {b.orderTotal ? (
          <div>
            <dt>Pre-order total, with tax</dt>
            <dd>{inr(b.orderTotal)}</dd>
          </div>
        ) : null}
        {b.deposit ? (
          <div>
            <dt>Deposit{b.depositDue ? `, ${inr(b.depositDue)} unpaid` : ", paid"}</dt>
            <dd>{inr(b.deposit)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Paid online</dt>
          <dd>{inr(b.paid)}</dd>
        </div>
        <div className={b.outstanding ? "is-due" : ""}>
          <dt>{b.outstanding ? "To collect" : "Outstanding"}</dt>
          <dd>{inr(b.outstanding)}</dd>
        </div>
      </dl>
      <p className="hint">Scanning confirms the booking, not a payment.</p>
    </div>
  );
}
