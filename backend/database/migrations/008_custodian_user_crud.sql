-- ==============================================================================
-- KM100 SKILLS AND TRAINING CENTER, INC.
-- Migration 008: Custodian Update & Delete Governance for Employee Accounts
-- ==============================================================================

-- 1. Allow Property Custodian (admin) to update Staff / Training Instructor profiles
DROP POLICY IF EXISTS "Allow admin update employee profiles" ON public.profiles;
CREATE POLICY "Allow admin update employee profiles" ON public.profiles
    FOR UPDATE TO authenticated
    USING (
        public.is_admin()
        AND role IN ('staff', 'instructor')
    )
    WITH CHECK (
        public.is_admin()
        AND role IN ('staff', 'instructor')
        AND facility_id IN ('fac-km100-stc', 'fac-petc', 'fac-knoah-mari', 'fac-red-goose')
        AND (role <> 'instructor' OR facility_id = 'fac-km100-stc')
    );

-- 2. Allow Property Custodian (admin) to delete Staff / Training Instructor profiles
DROP POLICY IF EXISTS "Allow admin delete employee profiles" ON public.profiles;
CREATE POLICY "Allow admin delete employee profiles" ON public.profiles
    FOR DELETE TO authenticated
    USING (
        public.is_admin()
        AND id <> auth.uid()
        AND role IN ('staff', 'instructor')
    );

-- 3. Admin-only RPC to delete an employee profile and its auth.users record
CREATE OR REPLACE FUNCTION public.admin_delete_employee_account(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    target_role TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Only the Property Custodian can delete employee accounts.';
    END IF;

    IF p_user_id = auth.uid() THEN
        RAISE EXCEPTION 'The Property Custodian cannot delete their own account.';
    END IF;

    SELECT role INTO target_role
    FROM public.profiles
    WHERE id = p_user_id;

    IF target_role = 'admin' THEN
        RAISE EXCEPTION 'Custodian accounts cannot be deleted through employee management.';
    END IF;

    DELETE FROM public.profiles WHERE id = p_user_id;

    BEGIN
        DELETE FROM auth.users WHERE id = p_user_id;
    EXCEPTION
        WHEN insufficient_privilege THEN NULL;
    END;

    RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_employee_account(UUID) TO authenticated;
