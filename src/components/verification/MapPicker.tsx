"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";

const KOCHI: [number, number] = [9.9816, 76.2999];

/** Click the map or type coordinates; both end up in the same two form fields. */
export function MapPicker({ latitude, longitude, error }: { latitude: number | null; longitude: number | null; error?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const place = useRef<((lat: number, lng: number, pan?: boolean) => void) | null>(null);
  const [lat, setLat] = useState(latitude?.toFixed(6) ?? "");
  const [lng, setLng] = useState(longitude?.toFixed(6) ?? "");
  const initial = useRef<[number, number] | null>(latitude !== null && longitude !== null ? [latitude, longitude] : null);

  useEffect(() => {
    let gone = false;
    void import("leaflet").then(({ default: L }) => {
      if (gone || !box.current || map.current) return;
      const m = L.map(box.current, { scrollWheelZoom: false }).setView(initial.current ?? KOCHI, initial.current ? 16 : 12);
      map.current = m;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
      const icon = L.divIcon({
        className: "vf-pin",
        iconSize: [32, 40],
        iconAnchor: [16, 38],
        html: '<svg viewBox="0 0 32 40" width="32" height="40" aria-hidden="true"><path d="M16 1C7.7 1 1 7.6 1 15.8 1 27 16 39 16 39s15-12 15-23.2C31 7.6 24.3 1 16 1Z" fill="#b4502b" stroke="#fffcf8" stroke-width="2"/><circle cx="16" cy="16" r="5.5" fill="#fffcf8"/></svg>',
      });
      place.current = (a, b, pan) => {
        if (marker.current) marker.current.setLatLng([a, b]);
        else {
          marker.current = L.marker([a, b], { icon, draggable: true, title: "Restaurant location", alt: "Restaurant location" }).addTo(m);
          marker.current.on("dragend", () => {
            const p = marker.current!.getLatLng();
            setLat(p.lat.toFixed(6));
            setLng(p.lng.toFixed(6));
          });
        }
        if (pan) m.setView([a, b], Math.max(m.getZoom(), 15));
      };
      if (initial.current) place.current(...initial.current);
      m.on("click", (e) => {
        place.current?.(e.latlng.lat, e.latlng.lng);
        setLat(e.latlng.lat.toFixed(6));
        setLng(e.latlng.lng.toFixed(6));
      });
    });
    return () => {
      gone = true;
      map.current?.remove();
      map.current = marker.current = place.current = null;
    };
  }, []);

  function typed(a: string, b: string) {
    const x = Number(a);
    const y = Number(b);
    if (a && b && x >= 6 && x <= 38 && y >= 68 && y <= 98) place.current?.(x, y, true);
  }

  return (
    <div className="field full">
      <span className="vf-label" id="map-label">Map location</span>
      <div ref={box} className="vf-map" role="application" aria-labelledby="map-label" />
      <p className="hint">Click the map to place the pin, then drag it to the entrance. You can also enter the coordinates.</p>
      <div className="form-grid" style={{ marginTop: 8 }}>
        <div>
          <label htmlFor="latitude">Latitude</label>
          <input id="latitude" name="latitude" type="text" inputMode="decimal" value={lat} onChange={(e) => { setLat(e.target.value); typed(e.target.value, lng); }} aria-invalid={error ? true : undefined} aria-describedby={error ? "latitude-error" : undefined} />
        </div>
        <div>
          <label htmlFor="longitude">Longitude</label>
          <input id="longitude" name="longitude" type="text" inputMode="decimal" value={lng} onChange={(e) => { setLng(e.target.value); typed(lat, e.target.value); }} />
        </div>
      </div>
      {error ? <p className="vf-error" id="latitude-error">{error}</p> : null}
    </div>
  );
}
