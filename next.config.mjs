const isDev = process.env.NODE_ENV !== "production";

// Content Security Policy. Next.js inlines small bootstrap scripts, so 'unsafe-inline' is
// required for scripts without a nonce setup; 'unsafe-eval' and ws: are needed only by the
// dev server's hot reload. Images may come from this site or any https host (partner covers, OpenStreetMap tiles,
// restaurant photos and short-lived links to private documents).
// MapLibre reads its style, tiles, fonts and icons from OpenFreeMap, and runs its worker from this site.
// Razorpay Checkout loads its script from checkout.razorpay.com and runs in an api.razorpay.com frame.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://checkout.razorpay.com${isDev ? " 'unsafe-eval'" : ""}`,
  "frame-src https://api.razorpay.com https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' https://tiles.openfreemap.org https://api.razorpay.com https://lumberjack.razorpay.com${isDev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Hides the floating Next.js dev badge, so demos and screenshots look like the real app.
  devIndicators: false,
  // Lets phones/tablets on the local network, and Cloudflare quick-tunnel share links, load the dev server (hot reload, dev assets).
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "*.local", "*.trycloudflare.com"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(self \"https://api.razorpay.com\")" },
          ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
        ],
      },
      {
        // The check-in scanner is the only page that may use the camera. Later entries win.
        source: "/partner/scan",
        headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" }],
      },
    ];
  },
};

export default nextConfig;
