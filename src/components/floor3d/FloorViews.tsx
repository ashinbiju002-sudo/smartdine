"use client";

// Lightweight shell shared by the partner editor and the diner picker: the 2D | 3D toggle,
// the remembered view preference, WebGL detection and a lazily loaded, error-guarded 3D view.
// three.js is only downloaded when a user actually opens the 3D view.

import dynamic from "next/dynamic";
import { Component, useEffect, useState, type ReactNode } from "react";
import type { Floor3DProps } from "./Floor3D";

export type FloorView = "2d" | "3d";
const STORAGE_KEY = "sd-floor-view";

const Floor3DLazy = dynamic(() => import("./Floor3D"), {
  ssr: false,
  loading: () => (
    <div className="floor3d floor3d-loading" role="status">
      Loading 3D floor plan…
    </div>
  ),
});

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * Current view plus whether 3D is possible. 2D is the default (and the fallback on devices
 * without WebGL); a user's explicit choice is remembered across pages.
 */
export function useFloorView(): { view: FloorView; setView: (v: FloorView) => void; can3D: boolean } {
  const [view, setViewState] = useState<FloorView>("2d");
  const [can3D, setCan3D] = useState(true);
  useEffect(() => {
    const ok = hasWebGL();
    setCan3D(ok);
    try {
      if (ok && localStorage.getItem(STORAGE_KEY) === "3d") setViewState("3d");
    } catch {
      /* storage unavailable (private mode): keep 2D */
    }
  }, []);
  const setView = (v: FloorView) => {
    setViewState(v);
    try {
      localStorage.setItem(STORAGE_KEY, v);
    } catch {
      /* ignore */
    }
  };
  return { view: can3D ? view : "2d", setView, can3D };
}

export function FloorViewToggle({ view, onChange, can3D }: { view: FloorView; onChange: (v: FloorView) => void; can3D: boolean }) {
  return (
    <div className="view-toggle" role="radiogroup" aria-label="Floor plan view">
      <button type="button" role="radio" aria-checked={view === "2d"} onClick={() => onChange("2d")}>
        2D View
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={view === "3d"}
        onClick={() => onChange("3d")}
        disabled={!can3D}
        title={can3D ? "Interactive 3D floor plan" : "3D needs WebGL, which this device or browser does not support"}
      >
        3D View
      </button>
    </div>
  );
}

class Floor3DBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The 3D view, lazy-loaded; if WebGL fails at runtime it falls back to 2D via `onFail`. */
export function Floor3DView({ onFail, ...props }: Floor3DProps & { onFail: () => void }) {
  return (
    <Floor3DBoundary onFail={onFail}>
      <Floor3DLazy {...props} />
    </Floor3DBoundary>
  );
}
