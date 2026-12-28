import type { MetadataRoute } from "next";

/** Lets phones install the site, and describes it to the Android app in /android. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "SmartDine",
    short_name: "SmartDine",
    description: "Restaurant reservations in Kochi with live table availability and pre-ordering.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#faf5ef",
    theme_color: "#faf5ef",
    lang: "en-IN",
    categories: ["food", "lifestyle"],
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
