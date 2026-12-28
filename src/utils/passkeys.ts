import { supabase } from "./supabaseClient";

// Institutional security passkeys. Staff and Training Instructor each have a
// distinct key; the Property Custodian can rotate either one at any time.
export const DEFAULT_PASSKEY = "KM100-2026";
export const DEFAULT_ADMIN_PASSKEY = DEFAULT_PASSKEY;
export const DEFAULT_STAFF_PASSKEY = "KM100-STAFF-2026";
export const DEFAULT_INSTRUCTOR_PASSKEY = "KM100-INSTRUCTOR-2026";
export const PASSKEYS_STORAGE_KEY = "km100_institutional_passkeys_v1";

export const VALID_STAFF_PASSKEYS = [DEFAULT_STAFF_PASSKEY];

export const VALID_INSTRUCTOR_PASSKEYS = [DEFAULT_INSTRUCTOR_PASSKEY];

export const VALID_ADMIN_PASSKEYS = [DEFAULT_ADMIN_PASSKEY, "KM100-ADMIN-2026"];

export const VALID_INSTITUTIONAL_PASSKEYS = Array.from(
  new Set([
    ...VALID_ADMIN_PASSKEYS,
    ...VALID_STAFF_PASSKEYS,
    ...VALID_INSTRUCTOR_PASSKEYS,
  ]),
);

export interface InstitutionalPasskeys {
  /** Legacy alias retained as the custodian/admin key. */
  passkey: string;
  adminPasskey: string;
  staffPasskey: string;
  instructorPasskey: string;
}

function defaultInstitutionalPasskeys(): InstitutionalPasskeys {
  return {
    passkey: DEFAULT_ADMIN_PASSKEY,
    adminPasskey: DEFAULT_ADMIN_PASSKEY,
    staffPasskey: DEFAULT_STAFF_PASSKEY,
    instructorPasskey: DEFAULT_INSTRUCTOR_PASSKEY,
  };
}

export function normalizePasskey(key: string): string {
  return (key || "").trim().replace(/[-\s]/g, "").toLowerCase();
}

export function getInstitutionalPasskeys(): InstitutionalPasskeys {
  if (typeof window === "undefined" || !window.localStorage) {
    return defaultInstitutionalPasskeys();
  }
  try {
    const raw = localStorage.getItem(PASSKEYS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const legacyKey = parsed.passkey;
      const adminPasskey =
        parsed.adminPasskey || legacyKey || DEFAULT_ADMIN_PASSKEY;
      const staffPasskey =
        parsed.staffPasskey || legacyKey || DEFAULT_STAFF_PASSKEY;
      const instructorPasskey =
        parsed.instructorPasskey || DEFAULT_INSTRUCTOR_PASSKEY;
      return {
        passkey: adminPasskey,
        adminPasskey,
        staffPasskey,
        instructorPasskey,
      };
    }
  } catch (e) {
    console.warn("Failed to read passkeys from localStorage", e);
  }
  return defaultInstitutionalPasskeys();
}

export function updateInstitutionalPasskeys(
  newPasskeys: Partial<InstitutionalPasskeys>,
): { success: boolean; passkeys: InstitutionalPasskeys; error?: string } {
  const current = getInstitutionalPasskeys();
  const pick = (value: string | undefined, fallback: string) =>
    value !== undefined && value.trim() ? value.trim() : fallback;

  const adminPasskey = pick(
    newPasskeys.adminPasskey ?? newPasskeys.passkey,
    current.adminPasskey,
  );
  const staffPasskey = pick(newPasskeys.staffPasskey, current.staffPasskey);
  const instructorPasskey = pick(
    newPasskeys.instructorPasskey,
    current.instructorPasskey,
  );

  if (adminPasskey.length < 6) {
    return {
      success: false,
      passkeys: current,
      error: "Custodian passkey must be at least 6 characters long.",
    };
  }
  if (staffPasskey.length < 6) {
    return {
      success: false,
      passkeys: current,
      error: "Staff passkey must be at least 6 characters long.",
    };
  }
  if (instructorPasskey.length < 6) {
    return {
      success: false,
      passkeys: current,
      error: "Training Instructor passkey must be at least 6 characters long.",
    };
  }
  if (normalizePasskey(staffPasskey) === normalizePasskey(instructorPasskey)) {
    return {
      success: false,
      passkeys: current,
      error: "Staff and Training Instructor passkeys must be different.",
    };
  }

  const updated: InstitutionalPasskeys = {
    passkey: adminPasskey,
    adminPasskey,
    staffPasskey,
    instructorPasskey,
  };

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.setItem(PASSKEYS_STORAGE_KEY, JSON.stringify(updated));
    }
  } catch (e) {
    console.error("Failed to write passkeys to localStorage", e);
    return {
      success: false,
      passkeys: current,
      error: "Failed to persist new passkeys to storage.",
    };
  }

  // Best-effort sync to server-side institutional_passkeys table (admin-only RPC)
  try {
    Promise.resolve(
      supabase.rpc("rotate_institutional_passkeys", {
        p_admin_passkey: adminPasskey,
        p_staff_passkey: staffPasskey,
        p_instructor_passkey: instructorPasskey,
      }),
    ).catch(() => {});
  } catch {
    // Offline or RPC not yet deployed
  }

  return { success: true, passkeys: updated };
}

export function resetInstitutionalPasskeys(): InstitutionalPasskeys {
  const defaults = defaultInstitutionalPasskeys();
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.removeItem(PASSKEYS_STORAGE_KEY);
    }
  } catch (e) {
    console.error("Failed to reset passkeys", e);
  }
  try {
    Promise.resolve(
      supabase.rpc("rotate_institutional_passkeys", {
        p_admin_passkey: defaults.adminPasskey,
        p_staff_passkey: defaults.staffPasskey,
        p_instructor_passkey: defaults.instructorPasskey,
      }),
    ).catch(() => {});
  } catch {
    // Offline or RPC not yet deployed
  }
  return defaults;
}

function hasCustomPasskeys(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      Boolean(window.localStorage?.getItem(PASSKEYS_STORAGE_KEY))
    );
  } catch {
    return false;
  }
}

export function isAuthorizedPasskey(key: string): boolean {
  const clean = normalizePasskey(key);
  if (!clean) return false;
  const current = getInstitutionalPasskeys();
  const activeKeys = [
    current.adminPasskey,
    current.staffPasskey,
    current.instructorPasskey,
  ];
  if (activeKeys.some((k) => normalizePasskey(k) === clean)) return true;
  if (hasCustomPasskeys()) return false;
  return VALID_INSTITUTIONAL_PASSKEYS.some(
    (k) => normalizePasskey(k) === clean,
  );
}

export function isAuthorizedStaffPasskey(key: string): boolean {
  const clean = normalizePasskey(key);
  if (!clean) return false;
  if (normalizePasskey(getInstitutionalPasskeys().staffPasskey) === clean) {
    return true;
  }
  if (hasCustomPasskeys()) return false;
  return VALID_STAFF_PASSKEYS.some((k) => normalizePasskey(k) === clean);
}

export function isAuthorizedInstructorPasskey(key: string): boolean {
  const clean = normalizePasskey(key);
  if (!clean) return false;
  if (
    normalizePasskey(getInstitutionalPasskeys().instructorPasskey) === clean
  ) {
    return true;
  }
  if (hasCustomPasskeys()) return false;
  return VALID_INSTRUCTOR_PASSKEYS.some((k) => normalizePasskey(k) === clean);
}

export function isAuthorizedAdminPasskey(key: string): boolean {
  const clean = normalizePasskey(key);
  if (!clean) return false;
  if (normalizePasskey(getInstitutionalPasskeys().adminPasskey) === clean) {
    return true;
  }
  if (hasCustomPasskeys()) return false;
  return VALID_ADMIN_PASSKEYS.some((k) => normalizePasskey(k) === clean);
}
