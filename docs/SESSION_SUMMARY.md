# SmartDine: session summary (15 Dec 2026)

## How to run

```powershell
cd C:\smartdine
npm install        # first time only
npm run setup      # first time only: creates prisma/dev.db and loads demo data
npm run dev        # http://localhost:3000
```

Other commands: `npm test` (unit tests), `npm run typecheck`, `npm run build`, `npm run db:reset` (wipe and re-seed).

### Demo accounts (local only)

| Role | Email | Password |
| --- | --- | --- |
| Customer | customer@smartdine.local | Customer@123 |
| Partner (Malabar Spice House) | partner@smartdine.local | Partner@123 |
| Partner (pending approval) | partner2@smartdine.local | Partner@123 |
| Admin | admin@smartdine.local | Admin@123 |

### Opening it on a phone or another device

1. Start the dev server with `npm run dev` on this PC.
2. Connect the other device to the **same Wi-Fi**.
3. Open `http://<PC address>:3000`. In this session the address was **http://192.168.29.128:3000**.
   If it changes, run `ipconfig` and use the "IPv4 Address".

`next.config.mjs` sets `allowedDevOrigins` so the dev server works from local-network devices. Windows Firewall already
allows Node.js. If the page doesn't load, check the device isn't on mobile data or guest Wi-Fi, and that the router
doesn't have "client/AP isolation" turned on. While the server is running, anyone on the same Wi-Fi can open it, so
stop it when you're done.

## What changed

The stack is unchanged (Next.js 15, React 19, Prisma + SQLite) and **no new npm dependencies** were added.

- **Design:** a new design system in `src/app/globals.css` (warm neutrals, one terracotta accent, serif headings),
  hand-drawn SVG icons, dependency-free charts, local photos (`docs/IMAGE_CREDITS.md`), page transitions,
  loading/empty/error states, mobile bottom navigation.
- **Customers:**
  - new homepage; search with filters and live free-table counts;
  - restaurant page with an interactive **floor plan** to pick a time and table;
  - recommendations that show their reasons; allergy-safe dish suggestions; menu by category;
  - booking confirmation with a reference number, print and calendar (.ics) file;
  - reservation history, favourites, notification settings, profile with password change.
- **Restaurant partners:**
  - day view of reservations (seat, no-show, complete, cancel, regulars, allergy notes);
  - drag-and-drop floor-plan editor; customer list; bulk price changes;
  - analytics with daily/weekly/monthly charts, a peak-hour heatmap, a 7-day outlook and CSV export;
  - review replies; pausing online bookings with a message to diners.
- **Admins:**
  - platform charts; listing approval (a reason is required to reject or suspend);
  - users and roles (the last admin can't be demoted); reservation monitoring;
  - reports; activity/audit log; CSV report.
- **"Smart" features** use real data and stated formulas, and every estimate is labelled with its basis. Details are in
  `docs/IMPROVEMENT_PLAN.md`.
- **Security:**
  - per-restaurant booking lock (no double booking) and a duplicate-booking guard;
  - status changes can't overwrite each other;
  - sign-in rate limiting that doesn't reveal which emails exist; checked redirects;
  - security headers; session cleanup; role changes and suspensions sign the user out.
- **Data:** schema changes only add tables and columns. The demo database was re-seeded with 90 days of history
  (about 1,300 past bookings). Backups are in `prisma/backups/`.

Full write-up: `docs/IMPROVEMENT_PLAN.md`. Change log: `docs/WORK_HISTORY.md`.

## Testing done

- `tsc` clean; **75 unit tests passing**; `npm run build` succeeds (including lint).
- Every page crawled as guest, customer, partner and admin: no server errors.
- Headless-browser run:
  - protected page sends you to sign-in, wrong password is rejected, sign-in returns you to the page you wanted;
  - booking via the floor plan, confirmation, calendar download, saving a favourite, cancelling, signing out.

  All steps passed. One run missed the cancel message on screen, but the database showed the booking cancelled. Test
  bookings were deleted afterwards.
- Concurrency test: 10 simultaneous bookings for 2 tables gave exactly 2 bookings on different tables.
- Desktop and phone-width screenshots: no sideways scrolling, no console errors.

## Known limitations

- Autopilot, compare, deals, groups, assistant and the partner overview, kitchen and deals pages use the new styling
  but weren't redesigned.
- The booking lock works within a single server process. Several servers would need a database-level constraint
  (for example PostgreSQL). The sign-in rate limit is held in memory and resets on restart.
- "Revenue" counts only pre-orders made through SmartDine (stated in the UI).
- A listing's star rating is a fixed seed value, so it differs from the average of written reviews.
- Notifications are in-app only (no email or SMS).
- A logged-in user opening another role's area is redirected by the page itself rather than the middleware. No
  protected content is shown.
- One hydration warning appeared once in testing and didn't recur.
