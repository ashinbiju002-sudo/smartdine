-- 1. A table can never hold two overlapping active bookings, whatever the application does.
--    The statuses match ACTIVE_STATUSES in src/lib/logic/status.ts. Ranges are half-open, so a booking
--    may start exactly when the previous one ends.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
    CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions; -- Supabase keeps extensions here
  ELSE
    CREATE EXTENSION IF NOT EXISTS btree_gist;
  END IF;
END $$;

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_time_order" CHECK ("endAt" > "startAt"),
  ADD CONSTRAINT "Reservation_no_table_overlap"
    EXCLUDE USING gist ("tableId" WITH =, tsrange("startAt", "endAt") WITH &&)
    WHERE ("status" IN ('CONFIRMED', 'CHECKED_IN', 'SEATED'));

-- 2. Supabase publishes the public schema through its Data API. SmartDine never uses that API: it connects
--    as the table owner, which row level security does not restrict. With RLS on and no policies, the API
--    roles see nothing. New tables need ENABLE ROW LEVEL SECURITY in their own migration too.
DO $$
DECLARE
  t record;
  r text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
    END IF;
  END LOOP;
END $$;
