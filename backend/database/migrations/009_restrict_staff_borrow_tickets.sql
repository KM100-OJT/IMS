-- ==============================================================================
-- KM100 SKILLS AND TRAINING CENTER, INC.
-- Migration 009: Restrict Borrow Tickets from Staff Role
-- ==============================================================================

DROP POLICY IF EXISTS "Allow authenticated insert borrow_tickets" ON public.borrow_tickets;
CREATE POLICY "Allow authenticated insert borrow_tickets" ON public.borrow_tickets
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() = 'instructor'
            AND facility_id = public.current_user_facility()
        )
    );

DROP POLICY IF EXISTS "Allow authenticated update borrow_tickets" ON public.borrow_tickets;
CREATE POLICY "Allow authenticated update borrow_tickets" ON public.borrow_tickets
    FOR UPDATE TO authenticated
    USING (
        public.is_admin()
        OR (
            public.current_user_role() = 'instructor'
            AND facility_id = public.current_user_facility()
        )
    )
    WITH CHECK (
        public.is_admin()
        OR (
            public.current_user_role() = 'instructor'
            AND facility_id = public.current_user_facility()
        )
    );
