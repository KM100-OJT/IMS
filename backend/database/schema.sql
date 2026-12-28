-- ==============================================================================
-- KM100 SKILLS AND TRAINING CENTER, INC.
-- Supabase PostgreSQL Database Schema & Security Architecture
-- Version: 2.2.0 (Consolidated with Migrations 002-007)
-- ==============================================================================

-- 0. User Profiles & Role-Based Access Control (RBAC)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT,
    role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff', 'instructor')),
    facility_id TEXT NOT NULL DEFAULT 'fac-km100-stc',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 1. Facilities / Branches Table
CREATE TABLE IF NOT EXISTS public.facilities (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    full_name TEXT NOT NULL,
    description TEXT DEFAULT '',
    badge_class TEXT DEFAULT '',
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Facility Rooms Table
CREATE TABLE IF NOT EXISTS public.rooms (
    id TEXT PRIMARY KEY,
    facility_id TEXT NOT NULL DEFAULT 'fac-km100-stc',
    name TEXT NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rooms_facility ON public.rooms(facility_id);

-- 3. Dynamic Column Schema Table (Text, Number, Dropdown)
CREATE TABLE IF NOT EXISTS public.columns_schema (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    order_index INT NOT NULL DEFAULT 0,
    options JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Inventory Items & Equipment Register
CREATE TABLE IF NOT EXISTS public.inventory_items (
    id TEXT PRIMARY KEY,
    room_id TEXT REFERENCES public.rooms(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General',
    quantity NUMERIC NOT NULL DEFAULT 0,
    units TEXT NOT NULL DEFAULT 'pcs',
    condition TEXT NOT NULL DEFAULT 'Working',
    remarks TEXT DEFAULT '',
    custom_fields JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for fast searching and filtering
CREATE INDEX IF NOT EXISTS idx_inventory_items_room ON public.inventory_items(room_id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_category ON public.inventory_items(category);
CREATE INDEX IF NOT EXISTS idx_inventory_items_condition ON public.inventory_items(condition);

-- 5. Row Level Security (RLS) Policies (Institutional Access Only)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.columns_schema ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;

-- Helper: check if the current authenticated user is a Property Custodian (admin)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  );
$$;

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

GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_facility() TO authenticated;

-- Profiles: Authenticated users can read their own profile (admins can read all).
-- Anonymous users must use check_admin_registered() instead of reading PII.
DROP POLICY IF EXISTS "Allow public read profiles" ON public.profiles;
DROP POLICY IF EXISTS "Allow authenticated read own or admin profiles" ON public.profiles;
CREATE POLICY "Allow authenticated read own or admin profiles" ON public.profiles
    FOR SELECT TO authenticated USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Allow users insert own profile" ON public.profiles;
CREATE POLICY "Allow users insert own profile" ON public.profiles
    FOR INSERT TO authenticated WITH CHECK (
        auth.uid() = id
        AND (
            (role = 'staff' AND facility_id IN ('fac-km100-stc', 'fac-petc', 'fac-knoah-mari', 'fac-red-goose'))
            OR (role = 'instructor' AND facility_id = 'fac-km100-stc')
            OR (role = 'admin' AND facility_id = 'fac-km100-stc'
                AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin'))
        )
    );

DROP POLICY IF EXISTS "Allow admin insert profiles" ON public.profiles;
CREATE POLICY "Allow admin insert profiles" ON public.profiles
    FOR INSERT TO authenticated WITH CHECK (
        public.is_admin()
        AND role IN ('staff', 'instructor')
        AND facility_id IN ('fac-km100-stc', 'fac-petc', 'fac-knoah-mari', 'fac-red-goose')
    );

DROP POLICY IF EXISTS "Allow users update own profile" ON public.profiles;
CREATE POLICY "Allow users update own profile" ON public.profiles
    FOR UPDATE TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (
        auth.uid() = id
        AND role IS NOT DISTINCT FROM (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
        AND facility_id IS NOT DISTINCT FROM (SELECT p.facility_id FROM public.profiles p WHERE p.id = auth.uid())
    );

DROP POLICY IF EXISTS "Allow admin update employee profiles" ON public.profiles;
CREATE POLICY "Allow admin update employee profiles" ON public.profiles
    FOR UPDATE TO authenticated
    USING (public.is_admin() AND role IN ('staff', 'instructor'))
    WITH CHECK (
        public.is_admin()
        AND role IN ('staff', 'instructor')
        AND facility_id IN ('fac-km100-stc', 'fac-petc', 'fac-knoah-mari', 'fac-red-goose')
        AND (role <> 'instructor' OR facility_id = 'fac-km100-stc')
    );

DROP POLICY IF EXISTS "Allow admin delete employee profiles" ON public.profiles;
CREATE POLICY "Allow admin delete employee profiles" ON public.profiles
    FOR DELETE TO authenticated
    USING (
        public.is_admin()
        AND id <> auth.uid()
        AND role IN ('staff', 'instructor')
    );

-- 0.1 Automatic Profile Creation Trigger on Sign-Up (auth.users -> public.profiles)
-- Security: only allow 'admin' role if no admin exists yet; never elevate role on conflict.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    requested_role TEXT := COALESCE(new.raw_user_meta_data->>'role', 'staff');
    requested_facility TEXT := COALESCE(new.raw_user_meta_data->>'facility_id', 'fac-km100-stc');
    assigned_role TEXT := 'staff';
BEGIN
    IF requested_facility NOT IN ('fac-km100-stc', 'fac-petc', 'fac-knoah-mari', 'fac-red-goose') THEN
        requested_facility := 'fac-km100-stc';
    END IF;

    IF requested_role = 'admin' AND requested_facility = 'fac-km100-stc'
       AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') THEN
        assigned_role := 'admin';
    ELSIF requested_role = 'instructor' AND requested_facility = 'fac-km100-stc' THEN
        assigned_role := 'instructor';
    END IF;

    INSERT INTO public.profiles (id, email, full_name, role, facility_id)
    VALUES (
        new.id,
        new.email,
        COALESCE(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
        assigned_role,
        requested_facility
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        updated_at = NOW();
    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 0.2 Public RPC: returns TRUE if any admin profile exists (callable by anon role)
CREATE OR REPLACE FUNCTION public.check_admin_registered()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin' LIMIT 1);
$$;

GRANT EXECUTE ON FUNCTION public.check_admin_registered() TO anon, authenticated;

-- Facilities: Authenticated read; admin-only write
DROP POLICY IF EXISTS "Allow authenticated read facilities" ON public.facilities;
CREATE POLICY "Allow authenticated read facilities" ON public.facilities
    FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow admin write facilities" ON public.facilities;
CREATE POLICY "Allow admin write facilities" ON public.facilities
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Rooms: Authenticated read; admin-only write
DROP POLICY IF EXISTS "Allow authenticated read rooms" ON public.rooms;
CREATE POLICY "Allow authenticated read rooms" ON public.rooms
    FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow authenticated write rooms" ON public.rooms;
DROP POLICY IF EXISTS "Allow admin write rooms" ON public.rooms;
CREATE POLICY "Allow admin write rooms" ON public.rooms
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Schema Columns: Authenticated read; admin-only write
DROP POLICY IF EXISTS "Allow authenticated read columns" ON public.columns_schema;
CREATE POLICY "Allow authenticated read columns" ON public.columns_schema
    FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow authenticated write columns" ON public.columns_schema;
DROP POLICY IF EXISTS "Allow admin write columns" ON public.columns_schema;
CREATE POLICY "Allow admin write columns" ON public.columns_schema
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Inventory Items: Authenticated read; facility-scoped Staff/Admin insert & update; admin-only delete
DROP POLICY IF EXISTS "Allow authenticated read items" ON public.inventory_items;
CREATE POLICY "Allow authenticated read items" ON public.inventory_items
    FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow authenticated write items" ON public.inventory_items;
DROP POLICY IF EXISTS "Allow authenticated insert items" ON public.inventory_items;
CREATE POLICY "Allow authenticated insert items" ON public.inventory_items
    FOR INSERT TO authenticated WITH CHECK (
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
DROP POLICY IF EXISTS "Allow admin delete items" ON public.inventory_items;
CREATE POLICY "Allow admin delete items" ON public.inventory_items
    FOR DELETE TO authenticated USING (public.is_admin());

-- 6. Operational Tables (Audit Sessions, Borrow Tickets, Notifications, Inventory Logs, Passkeys)
CREATE TABLE IF NOT EXISTS public.audit_sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    facility_id TEXT NOT NULL DEFAULT 'fac-km100-stc',
    room_id TEXT NOT NULL DEFAULT 'ALL',
    room_name TEXT NOT NULL DEFAULT 'All Rooms',
    training_start_date TEXT NOT NULL DEFAULT '',
    training_end_date TEXT,
    created_by TEXT NOT NULL DEFAULT 'Property Custodian',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    payload JSONB DEFAULT '{}'::jsonb
);
ALTER TABLE public.audit_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow authenticated read audit_sessions" ON public.audit_sessions
    FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow authenticated insert audit_sessions" ON public.audit_sessions
    FOR INSERT TO authenticated WITH CHECK (
        public.is_admin() OR (public.current_user_role() = 'staff' AND facility_id = public.current_user_facility())
    );
CREATE POLICY "Allow authenticated update audit_sessions" ON public.audit_sessions
    FOR UPDATE TO authenticated
    USING (public.is_admin() OR (public.current_user_role() = 'staff' AND facility_id = public.current_user_facility()))
    WITH CHECK (public.is_admin() OR (public.current_user_role() = 'staff' AND facility_id = public.current_user_facility()));
CREATE POLICY "Allow admin delete audit_sessions" ON public.audit_sessions
    FOR DELETE TO authenticated USING (public.is_admin());

CREATE TABLE IF NOT EXISTS public.borrow_tickets (
    id TEXT PRIMARY KEY,
    ticket_number TEXT NOT NULL,
    item_id TEXT NOT NULL,
    item_name TEXT NOT NULL DEFAULT '',
    facility_id TEXT NOT NULL DEFAULT 'fac-km100-stc',
    room_id TEXT NOT NULL DEFAULT '',
    room_name TEXT NOT NULL DEFAULT '',
    quantity NUMERIC NOT NULL DEFAULT 1,
    units TEXT NOT NULL DEFAULT 'pcs',
    student_name TEXT NOT NULL DEFAULT '',
    student_id_number TEXT,
    student_email TEXT,
    instructor_name TEXT NOT NULL DEFAULT '',
    instructor_email TEXT NOT NULL DEFAULT '',
    purpose TEXT NOT NULL DEFAULT '',
    expected_return_at TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending_instructor',
    requested_at TIMESTAMPTZ DEFAULT NOW(),
    approved_at TIMESTAMPTZ,
    approved_by TEXT,
    borrowed_at TIMESTAMPTZ,
    returned_at TIMESTAMPTZ,
    rejected_reason TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    payload JSONB DEFAULT '{}'::jsonb
);
ALTER TABLE public.borrow_tickets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow authenticated read borrow_tickets" ON public.borrow_tickets
    FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow authenticated insert borrow_tickets" ON public.borrow_tickets
    FOR INSERT TO authenticated WITH CHECK (
        public.is_admin() OR (public.current_user_role() = 'instructor' AND facility_id = public.current_user_facility())
    );
CREATE POLICY "Allow authenticated update borrow_tickets" ON public.borrow_tickets
    FOR UPDATE TO authenticated
    USING (public.is_admin() OR (public.current_user_role() = 'instructor' AND facility_id = public.current_user_facility()))
    WITH CHECK (public.is_admin() OR (public.current_user_role() = 'instructor' AND facility_id = public.current_user_facility()));
CREATE POLICY "Allow admin delete borrow_tickets" ON public.borrow_tickets
    FOR DELETE TO authenticated USING (public.is_admin());

CREATE TABLE IF NOT EXISTS public.custodian_notifications (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL,
    ticket_number TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL DEFAULT 'approved_borrow',
    title TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    item_name TEXT NOT NULL DEFAULT '',
    student_name TEXT NOT NULL DEFAULT '',
    room_name TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    read BOOLEAN NOT NULL DEFAULT FALSE
);
ALTER TABLE public.custodian_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow admin read custodian_notifications" ON public.custodian_notifications
    FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Allow authenticated insert custodian_notifications" ON public.custodian_notifications
    FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Allow admin update custodian_notifications" ON public.custodian_notifications
    FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Allow admin delete custodian_notifications" ON public.custodian_notifications
    FOR DELETE TO authenticated USING (public.is_admin());

CREATE TABLE IF NOT EXISTS public.inventory_logs (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL,
    item_name TEXT NOT NULL DEFAULT '',
    facility_id TEXT NOT NULL DEFAULT 'fac-km100-stc',
    room_id TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL DEFAULT 'updated',
    previous_qty NUMERIC NOT NULL DEFAULT 0,
    new_qty NUMERIC NOT NULL DEFAULT 0,
    qty_delta NUMERIC NOT NULL DEFAULT 0,
    timestamp TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.inventory_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow authenticated read inventory_logs" ON public.inventory_logs
    FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow authenticated insert inventory_logs" ON public.inventory_logs
    FOR INSERT TO authenticated WITH CHECK (
        public.is_admin() OR (public.current_user_role() = 'staff' AND facility_id = public.current_user_facility())
    );

CREATE TABLE IF NOT EXISTS public.institutional_passkeys (
    role TEXT PRIMARY KEY CHECK (role IN ('admin', 'staff', 'instructor')),
    passkey_normalized TEXT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.institutional_passkeys ENABLE ROW LEVEL SECURITY;

-- 7. Real-Time Subscription Publication
ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles, public.facilities, public.rooms, public.columns_schema, public.inventory_items, public.audit_sessions, public.borrow_tickets, public.custodian_notifications, public.inventory_logs;
