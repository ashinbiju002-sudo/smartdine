// Opening hours, slots and "today" use the server's local time. Hosts such as Vercel run in UTC and
// reserve the TZ variable, so the restaurants' timezone is applied here, before any date is read.
process.env.TZ = process.env.APP_TIMEZONE?.trim() || "Asia/Kolkata";

export {};
