-- ==============================================================================
-- KM100 SKILLS AND TRAINING CENTER, INC.
-- Migration 007: Facility-Scoped RLS & Explicit rooms.facility_id Column
-- ==============================================================================

-- 1. Add explicit facility_id column to rooms and backfill from description/id
ALTER TABLE public.rooms
    ADD COLUMN IF NOT EXISTS facility_id TEXT NOT NULL DEFAULT 'fac-km100-stc';

UPDATE public.rooms
SET facility_id = COALESCE(
    NULLIF((regexp_match(COALESCE(description, ''), '\[FACILITY:([A-Za-z0-9_-]+)\]'))[1], ''),
    CASE
        WHEN id LIKE 'room-petc%' THEN 'fac-petc'
        WHEN id LIKE 'room-km%' THEN 'fac-knoah-mari'
        WHEN id LIKE 'room-rg%' THEN 'fac-red-goose'
        ELSE 'fac-km100-stc'
    END
)
WHERE facility_id = 'fac-km100-stc';

CREATE INDEX IF NOT EXISTS idx_rooms_facility ON public.rooms(facility_id);

-- 2. Role and facility lookup helpers (SECURITY DEFINER to avoid RLS recursion)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_facility()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT facility_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_facility() TO authenticated;

-- 3. Scope inventory_items writes by role and facility (instructors are read-only)
DROP POLICY IF EXISTS "Allow authenticated insert items" ON public.inventory_items;
CREATE POLICY "Allow authenticated insert items" ON public.inventory_items
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() = 'staff'
            AND (
                room_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.rooms r
                    WHERE r.id = room_id
                      AND r.facility_id = public.current_user_facility()
                )
            )
        )
    );

DROP POLICY IF EXISTS "Allow authenticated update items" ON public.inventory_items;
CREATE POLICY "Allow authenticated update items" ON public.inventory_items
    FOR UPDATE TO authenticated
    USING (
        public.is_admin()
        OR (
            public.current_user_role() = 'staff'
            AND (
                room_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.rooms r
                    WHERE r.id = room_id
                      AND r.facility_id = public.current_user_facility()
                )
            )
        )
    )
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() = 'staff'
            AND (
                room_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.rooms r
                    WHERE r.id = room_id
                      AND r.facility_id = public.current_user_facility()
                )
            )
        )
    );

-- 4. Scope audit_sessions writes by role and facility
DROP POLICY IF EXISTS "Allow authenticated insert audit_sessions" ON public.audit_sessions;
CREATE POLICY "Allow authenticated insert audit_sessions" ON public.audit_sessions
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() = 'staff'
            AND facility_id = public.current_user_facility()
        )
    );

DROP POLICY IF EXISTS "Allow authenticated update audit_sessions" ON public.audit_sessions;
CREATE POLICY "Allow authenticated update audit_sessions" ON public.audit_sessions
    FOR UPDATE TO authenticated
    USING (
        public.is_admin()
        OR (
            public.current_user_role() = 'staff'
            AND facility_id = public.current_user_facility()
        )
    )
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() = 'staff'
            AND facility_id = public.current_user_facility()
        )
    );

-- 5. Scope borrow_tickets writes by facility
DROP POLICY IF EXISTS "Allow authenticated insert borrow_tickets" ON public.borrow_tickets;
CREATE POLICY "Allow authenticated insert borrow_tickets" ON public.borrow_tickets
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() IN ('staff', 'instructor')
            AND facility_id = public.current_user_facility()
        )
    );

DROP POLICY IF EXISTS "Allow authenticated update borrow_tickets" ON public.borrow_tickets;
CREATE POLICY "Allow authenticated update borrow_tickets" ON public.borrow_tickets
    FOR UPDATE TO authenticated
    USING (
        public.is_admin()
        OR (
            public.current_user_role() IN ('staff', 'instructor')
            AND facility_id = public.current_user_facility()
        )
    )
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() IN ('staff', 'instructor')
            AND facility_id = public.current_user_facility()
        )
    );

-- 6. Scope inventory_logs inserts by role and facility
DROP POLICY IF EXISTS "Allow authenticated insert inventory_logs" ON public.inventory_logs;
CREATE POLICY "Allow authenticated insert inventory_logs" ON public.inventory_logs
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() = 'staff'
            AND facility_id = public.current_user_facility()
        )
    );
