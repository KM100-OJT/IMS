import {
  AppUser,
  AuditStaffMember,
  DEFAULT_FACILITIES,
  DEFAULT_FACILITY_ID,
  UserRole,
} from "../types/inventory";
import { ORGANIZATION } from "../config/organization";
import { createEphemeralSupabaseClient, supabase } from "./supabaseClient";
import {
  createSalt,
  hashPassword,
  hashPasswordLegacySha256,
} from "./authCrypto";
import {
  getInstitutionalPasskeys,
  isAuthorizedAdminPasskey,
  isAuthorizedInstructorPasskey,
  isAuthorizedStaffPasskey,
} from "./passkeys";

export {
  DEFAULT_PASSKEY,
  DEFAULT_ADMIN_PASSKEY,
  DEFAULT_STAFF_PASSKEY,
  DEFAULT_INSTRUCTOR_PASSKEY,
  PASSKEYS_STORAGE_KEY,
  VALID_STAFF_PASSKEYS,
  VALID_INSTRUCTOR_PASSKEYS,
  VALID_ADMIN_PASSKEYS,
  VALID_INSTITUTIONAL_PASSKEYS,
  getInstitutionalPasskeys,
  updateInstitutionalPasskeys,
  resetInstitutionalPasskeys,
  isAuthorizedPasskey,
  isAuthorizedStaffPasskey,
  isAuthorizedInstructorPasskey,
  isAuthorizedAdminPasskey,
} from "./passkeys";
export type { InstitutionalPasskeys } from "./passkeys";

const AUTH_STORAGE_KEY = "km100_auth_user_v1";
const REGISTERED_ACCOUNTS_KEY = "km100_registered_accounts_v1";

export function clearLocalAdminAccounts(): void {
  try {
    const accounts = readRegisteredAccounts();
    const withoutAdmin = accounts.filter((a) => a.role !== "admin");
    writeRegisteredAccounts(withoutAdmin);
  } catch {}
}

interface RegisteredAccount {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  facilityId?: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

function readRegisteredAccounts(): RegisteredAccount[] {
  try {
    const raw = localStorage.getItem(REGISTERED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (account): account is RegisteredAccount =>
        Boolean(account) &&
        typeof account.email === "string" &&
        typeof account.passwordHash === "string",
    );
  } catch {
    return [];
  }
}

function writeRegisteredAccounts(accounts: RegisteredAccount[]): void {
  try {
    localStorage.setItem(REGISTERED_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Storage disabled or quota exceeded
  }
}

// Institutional account directory metadata (no embedded plaintext credentials)
export const DEMO_STAFF_ACCOUNTS: Array<{
  email: string;
  role: UserRole;
  name: string;
}> = [];

export function normalizeUserRole(role: unknown): UserRole {
  if (
    role === "admin" ||
    role === "staff" ||
    role === "instructor" ||
    role === "student"
  ) {
    return role;
  }
  return "staff";
}

export function getRoleDisplayLabel(role?: UserRole): string {
  const key: UserRole =
    role === "admin" ||
    role === "instructor" ||
    role === "student" ||
    role === "staff"
      ? role
      : "staff";
  return ORGANIZATION.roles[key]?.label || ORGANIZATION.roles.staff.label;
}

export function getStoredUser(): AppUser | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.email) {
      const storedRole = normalizeUserRole(parsed.role);
      if (storedRole === "student") {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        return null;
      }
      return {
        id: parsed.id || `usr-${Date.now().toString(36)}`,
        email: parsed.email,
        role: storedRole,
        facilityId:
          typeof parsed.facilityId === "string"
            ? parsed.facilityId
            : storedRole === "admin"
              ? undefined
              : DEFAULT_FACILITY_ID,
        fullName: (parsed.fullName || parsed.email)
          .replace(/\s*\([^)]*\)/g, "")
          .trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function setStoredUser(user: AppUser | null): void {
  try {
    if (!user) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
    }
  } catch {
    // LocalStorage quota or disabled
  }
}

export function hasLocalAdminAccount(): boolean {
  const accounts = readRegisteredAccounts();
  return accounts.some((a) => a.role === "admin");
}

export async function checkAdminAccountExists(): Promise<boolean> {
  // 1. Cloud check: call the SECURITY DEFINER RPC (if deployed)
  try {
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "check_admin_registered",
    );
    if (!rpcError && typeof rpcData === "boolean") {
      if (rpcData === false) {
        clearLocalAdminAccounts();
        return false;
      }
      return true;
    }
  } catch {
    // RPC fallback
  }

  // 2. Cloud check: direct profiles query (when public read policy is applied)
  try {
    const { data: profiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("role", "admin");

    if (!profileError && Array.isArray(profiles)) {
      if (profiles.length > 0) {
        return true;
      } else {
        // Cloud profiles query succeeded and found 0 admin profiles:
        // That means the admin was deleted in Supabase.
        // Synchronize local cache by clearing stale admin accounts.
        clearLocalAdminAccounts();
        return false;
      }
    }
  } catch {
    // Supabase offline / network error fallback
  }

  // 3. Fallback: inspect local registered accounts
  return hasLocalAdminAccount();
}

export async function registerAccount(input: {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
  facilityId?: string;
  passkey?: string;
  adminKey?: string; // backwards compatibility alias
}): Promise<{ success: boolean; user?: AppUser; error?: string }> {
  const fullName = (input.fullName || "").trim();
  const email = (input.email || "").trim().toLowerCase();
  const password = input.password || "";
  const role: UserRole = normalizeUserRole(input.role);
  const facilityId = input.facilityId || DEFAULT_FACILITY_ID;
  const passkey = input.passkey || input.adminKey || "";

  if (!DEFAULT_FACILITIES.some((facility) => facility.id === facilityId)) {
    return { success: false, error: "Please select a valid company." };
  }
  if (role === "instructor" && facilityId !== DEFAULT_FACILITY_ID) {
    return {
      success: false,
      error: "Training Instructor accounts are only available for KM100.",
    };
  }
  if (role === "admin" && facilityId !== DEFAULT_FACILITY_ID) {
    return {
      success: false,
      error: "The Property Custodian account must be registered under KM100.",
    };
  }

  if (role === "student") {
    return {
      success: false,
      error:
        "Student accounts are not permitted. Please register as Staff or Training Instructor.",
    };
  }

  if (fullName.length < 2) {
    return { success: false, error: "Please enter your full name." };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: "Please enter a valid email address." };
  }

  if (
    password.length < 8 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password)
  ) {
    return {
      success: false,
      error:
        "Password must be at least 8 characters and include uppercase, lowercase, and numbers.",
    };
  }

  const isDemoAccount = DEMO_STAFF_ACCOUNTS.some(
    (account) => account.email.toLowerCase() === email,
  );
  if (isDemoAccount) {
    return {
      success: false,
      error:
        "An account with this email already exists. Please sign in instead.",
    };
  }

  let accounts = readRegisteredAccounts();
  let isRegistered = accounts.some(
    (account) => account.email.toLowerCase() === email,
  );

  // If flagged as registered in local cache, verify against Supabase cloud:
  // If the account was deleted in Supabase, reconcile and prune the stale local cache.
  if (isRegistered) {
    try {
      const { data: profileCheck, error: profileErr } = await supabase
        .from("profiles")
        .select("id, email")
        .ilike("email", email)
        .maybeSingle();

      if (!profileErr && !profileCheck) {
        accounts = accounts.filter(
          (account) => account.email.toLowerCase() !== email,
        );
        writeRegisteredAccounts(accounts);
        isRegistered = false;
      }
    } catch {
      // Offline fallback: keep protecting local registration if network is unavailable
    }
  }

  if (isRegistered) {
    return {
      success: false,
      error:
        "An account with this email already exists. Please sign in instead.",
    };
  }

  // Institutional Single-Admin Governance: Only 1 Property Custodian account can be registered
  if (role === "admin") {
    const localAdminExists = accounts.some(
      (account) =>
        account.role === "admin" && account.email.toLowerCase() !== email,
    );
    const cloudAdminExists = localAdminExists
      ? true
      : await checkAdminAccountExists();
    if (localAdminExists || cloudAdminExists) {
      return {
        success: false,
        error:
          "A Property Custodian account has already been registered. Additional accounts must be registered as Staff.",
      };
    }
    if (!passkey.trim() || !isAuthorizedAdminPasskey(passkey)) {
      return {
        success: false,
        error:
          "Invalid Custodian passkey. Administrator registration requires the authorized Custodian passkey.",
      };
    }
  } else if (role === "instructor") {
    if (!passkey.trim() || !isAuthorizedInstructorPasskey(passkey)) {
      return {
        success: false,
        error:
          "Invalid Training Instructor passkey. Registration requires the Instructor passkey issued by the Property Custodian.",
      };
    }
  } else {
    if (!passkey.trim() || !isAuthorizedStaffPasskey(passkey)) {
      return {
        success: false,
        error:
          "Invalid Staff passkey. Registration requires the Staff passkey issued by the Property Custodian.",
      };
    }
  }

  let salt: string;
  let passwordHash: string;
  try {
    salt = createSalt();
    passwordHash = await hashPassword(password, salt);
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Secure browser cryptography is required for registration.",
    };
  }
  let resolvedUserId = `usr-${role}-${Date.now().toString(36)}`;

  // Sync to Supabase Auth: reject explicit server-side auth/trigger errors
  // rather than bypassing them with local-only registration.
  try {
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          role,
          facility_id: facilityId,
          passkey: passkey.trim(),
        },
      },
    });

    if (authError) {
      return {
        success: false,
        error:
          authError.message ||
          "Cloud registration failed. Please verify your passkey and try again.",
      };
    }

    if (authData?.user) {
      resolvedUserId = authData.user.id;
      console.info(
        "[KM100 Auth] Registered successfully with Supabase cloud auth:",
        authData.user.id,
      );
      try {
        await supabase.from("profiles").upsert({
          id: authData.user.id,
          email: email,
          full_name: fullName,
          role: role,
          facility_id: facilityId,
          updated_at: new Date().toISOString(),
        });
      } catch (profileErr) {
        console.warn(
          "[KM100 Auth] Supabase profiles table sync note:",
          profileErr,
        );
      }
    }
  } catch (err) {
    console.warn("[KM100 Auth] Supabase registration offline fallback:", err);
  }

  const account: RegisteredAccount = {
    id: resolvedUserId,
    email,
    fullName,
    role,
    facilityId,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  // Save to local storage after registration
  writeRegisteredAccounts([...accounts, account]);

  const appUser: AppUser = {
    id: account.id,
    email: account.email,
    role: account.role,
    fullName: account.fullName,
    facilityId: account.facilityId,
  };
  setStoredUser(appUser);
  return { success: true, user: appUser };
}

/**
 * Allows the signed-in Property Custodian (admin) to create Staff or
 * Training Instructor accounts without overwriting their own session.
 */
export async function provisionAccountByCustodian(input: {
  fullName: string;
  email: string;
  password: string;
  role: "staff" | "instructor";
  facilityId?: string;
}): Promise<{ success: boolean; user?: AppUser; error?: string }> {
  const actor = getStoredUser();
  if (!actor || actor.role !== "admin") {
    return {
      success: false,
      error: "Only the Property Custodian can create employee accounts.",
    };
  }

  const fullName = (input.fullName || "").trim();
  const email = (input.email || "").trim().toLowerCase();
  const password = input.password || "";
  const role: UserRole = input.role === "instructor" ? "instructor" : "staff";
  const facilityId = input.facilityId || DEFAULT_FACILITY_ID;

  if (!DEFAULT_FACILITIES.some((facility) => facility.id === facilityId)) {
    return { success: false, error: "Please select a valid company." };
  }
  if (role === "instructor" && facilityId !== DEFAULT_FACILITY_ID) {
    return {
      success: false,
      error: "Training Instructor accounts are only available for KM100.",
    };
  }
  if (fullName.length < 2) {
    return { success: false, error: "Please enter the employee's full name." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      success: false,
      error: "Please enter a valid work email address.",
    };
  }
  if (
    password.length < 8 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password)
  ) {
    return {
      success: false,
      error:
        "Password must be at least 8 characters and include uppercase, lowercase, and numbers.",
    };
  }

  const accounts = readRegisteredAccounts();
  if (accounts.some((a) => a.email.toLowerCase() === email)) {
    return {
      success: false,
      error: "An account with this email already exists.",
    };
  }

  try {
    const { data: existingProfile } = await supabase
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();
    if (existingProfile) {
      return {
        success: false,
        error: "An account with this email already exists.",
      };
    }
  } catch {
    // Offline fallback
  }

  let salt: string;
  let passwordHash: string;
  try {
    salt = createSalt();
    passwordHash = await hashPassword(password, salt);
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Secure browser cryptography is required.",
    };
  }

  const activePasskeys = getInstitutionalPasskeys();
  const rolePasskey =
    role === "instructor"
      ? activePasskeys.instructorPasskey
      : activePasskeys.staffPasskey;

  let createdUserId = `usr-${role}-${Date.now().toString(36)}`;
  try {
    const ephemeral = createEphemeralSupabaseClient();
    const { data: authData, error: authError } = await ephemeral.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          role,
          facility_id: facilityId,
          passkey: rolePasskey,
        },
      },
    });
    if (authError) {
      return {
        success: false,
        error: authError.message || "Unable to create cloud account.",
      };
    }
    if (authData?.user?.id) {
      createdUserId = authData.user.id;
      try {
        await supabase.from("profiles").upsert({
          id: createdUserId,
          email,
          full_name: fullName,
          role,
          facility_id: facilityId,
          updated_at: new Date().toISOString(),
        });
      } catch {
        // Trigger handles profile creation
      }
    }
  } catch {
    // Offline fallback
  }

  const account: RegisteredAccount = {
    id: createdUserId,
    email,
    fullName,
    role,
    facilityId,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };
  writeRegisteredAccounts([...accounts, account]);

  return {
    success: true,
    user: {
      id: account.id,
      email: account.email,
      role: account.role,
      fullName: account.fullName,
      facilityId: account.facilityId,
    },
  };
}

/**
 * Allows the signed-in Property Custodian (admin) to update an employee's
 * full name, role, or company assignment.
 */
export async function updateEmployeeAccountByCustodian(input: {
  id?: string;
  email: string;
  fullName: string;
  role: "staff" | "instructor";
  facilityId: string;
}): Promise<{ success: boolean; member?: AuditStaffMember; error?: string }> {
  const actor = getStoredUser();
  if (!actor || actor.role !== "admin") {
    return {
      success: false,
      error: "Only the Property Custodian can update employee accounts.",
    };
  }

  const email = (input.email || "").trim().toLowerCase();
  const fullName = (input.fullName || "").trim();
  const role: "staff" | "instructor" =
    input.role === "instructor" ? "instructor" : "staff";
  const facilityId = input.facilityId || DEFAULT_FACILITY_ID;

  if (!email) {
    return { success: false, error: "Employee email is required." };
  }
  if (email === actor.email.trim().toLowerCase()) {
    return {
      success: false,
      error: "Use the My Profile tab to update your own Custodian account.",
    };
  }
  if (fullName.length < 2) {
    return { success: false, error: "Please enter the employee's full name." };
  }
  if (!DEFAULT_FACILITIES.some((facility) => facility.id === facilityId)) {
    return { success: false, error: "Please select a valid company." };
  }
  if (role === "instructor" && facilityId !== DEFAULT_FACILITY_ID) {
    return {
      success: false,
      error: "Training Instructor accounts are only available for KM100.",
    };
  }

  try {
    const query = input.id
      ? supabase
          .from("profiles")
          .update({
            full_name: fullName,
            role,
            facility_id: facilityId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", input.id)
      : supabase
          .from("profiles")
          .update({
            full_name: fullName,
            role,
            facility_id: facilityId,
            updated_at: new Date().toISOString(),
          })
          .ilike("email", email);

    const { error } = await query;
    if (error && !/0 rows|not found/i.test(error.message || "")) {
      console.warn("[KM100 Auth] Supabase employee update notice:", error);
    }
  } catch {
    // Offline fallback
  }

  const accounts = readRegisteredAccounts();
  const idx = accounts.findIndex((a) => a.email.trim().toLowerCase() === email);
  if (idx !== -1) {
    if (accounts[idx].role === "admin") {
      return {
        success: false,
        error: "Custodian accounts cannot be modified here.",
      };
    }
    accounts[idx] = {
      ...accounts[idx],
      fullName,
      role,
      facilityId,
    };
    writeRegisteredAccounts(accounts);
  }

  return {
    success: true,
    member: {
      id: input.id || accounts[idx]?.id || `prof-${email}`,
      email,
      fullName,
      role,
      facilityId,
    },
  };
}

/**
 * Allows the signed-in Property Custodian (admin) to remove an employee
 * account from the institutional directory and Supabase profiles/auth.
 */
export async function deleteEmployeeAccountByCustodian(input: {
  id?: string;
  email: string;
}): Promise<{ success: boolean; error?: string }> {
  const actor = getStoredUser();
  if (!actor || actor.role !== "admin") {
    return {
      success: false,
      error: "Only the Property Custodian can delete employee accounts.",
    };
  }

  const email = (input.email || "").trim().toLowerCase();
  if (!email) {
    return { success: false, error: "Employee email is required." };
  }
  if (email === actor.email.trim().toLowerCase() || input.id === actor.id) {
    return {
      success: false,
      error: "You cannot delete your own Property Custodian account.",
    };
  }

  const accounts = readRegisteredAccounts();
  const localMatch = accounts.find(
    (a) => a.email.trim().toLowerCase() === email,
  );
  if (localMatch?.role === "admin") {
    return {
      success: false,
      error: "Custodian accounts cannot be deleted.",
    };
  }

  let cloudFound = false;
  let cloudDeleted = false;
  let cloudErrorMsg = "";

  try {
    let targetId =
      input.id && !input.id.startsWith("usr-") && !input.id.startsWith("prof-")
        ? input.id
        : undefined;

    if (!targetId) {
      const { data: profileRow } = await supabase
        .from("profiles")
        .select("id, role")
        .ilike("email", email)
        .maybeSingle();
      if (profileRow?.role === "admin") {
        return {
          success: false,
          error: "Custodian accounts cannot be deleted.",
        };
      }
      if (profileRow?.id) {
        targetId = profileRow.id;
        cloudFound = true;
      }
    } else {
      cloudFound = true;
    }

    if (targetId) {
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        "admin_delete_employee_account",
        { p_user_id: targetId },
      );
      if (!rpcError && rpcData === true) {
        cloudDeleted = true;
      } else {
        const { data: delRows, error: delError } = await supabase
          .from("profiles")
          .delete()
          .eq("id", targetId)
          .select("id");

        if (!delError && Array.isArray(delRows) && delRows.length > 0) {
          cloudDeleted = true;
        } else if (delError) {
          cloudErrorMsg = delError.message;
        } else if (rpcError) {
          cloudErrorMsg = rpcError.message;
        }
      }
    }
  } catch {
    // Offline fallback
  }

  if (cloudFound && !cloudDeleted) {
    return {
      success: false,
      error: cloudErrorMsg
        ? `Unable to delete cloud account: ${cloudErrorMsg}`
        : "Unable to delete cloud account. Ensure migration 008 (admin_delete_employee_account & DELETE policy) is applied in Supabase and you are signed in as Custodian.",
    };
  }

  if (localMatch) {
    writeRegisteredAccounts(
      accounts.filter((a) => a.email.trim().toLowerCase() !== email),
    );
  }

  return { success: true };
}

export async function loginWithCredentials(
  email: string,
  password: string,
): Promise<{ success: boolean; user?: AppUser; error?: string }> {
  const cleanInput = (email || "").trim().toLowerCase();
  const cleanPass = (password || "").trim();

  if (!cleanInput || !cleanPass) {
    return {
      success: false,
      error: "Please enter both your employee email and password.",
    };
  }

  // 0. Accounts created through the sign-up flow (local-first, PBKDF2 password verification)
  const accounts = readRegisteredAccounts();
  const registeredAccount = accounts.find(
    (account) => account.email === cleanInput,
  );

  if (registeredAccount) {
    if (registeredAccount.role === "student") {
      return {
        success: false,
        error: "Student accounts are not permitted to sign in.",
      };
    }

    let passMatches = false;
    try {
      if (registeredAccount.passwordHash.startsWith("pbkdf2$")) {
        const passwordHash = await hashPassword(
          cleanPass,
          registeredAccount.salt,
        );
        passMatches = passwordHash === registeredAccount.passwordHash;
      } else {
        const legacyHash = await hashPasswordLegacySha256(
          cleanPass,
          registeredAccount.salt,
        );
        passMatches =
          legacyHash !== null && legacyHash === registeredAccount.passwordHash;
        // Transparently upgrade legacy SHA-256 hash to PBKDF2 on successful login
        if (passMatches) {
          try {
            const newSalt = createSalt();
            const newHash = await hashPassword(cleanPass, newSalt);
            const updated = accounts.map((a) =>
              a.email === registeredAccount.email
                ? { ...a, salt: newSalt, passwordHash: newHash }
                : a,
            );
            writeRegisteredAccounts(updated);
          } catch {
            // Best-effort upgrade
          }
        }
      }
    } catch {
      return {
        success: false,
        error: "Secure browser cryptography is required to verify credentials.",
      };
    }

    if (!passMatches) {
      return {
        success: false,
        error: "Incorrect email or password. Please try again.",
      };
    }

    const appUser: AppUser = {
      id: registeredAccount.id,
      email: registeredAccount.email,
      role: registeredAccount.role,
      fullName: registeredAccount.fullName,
      facilityId: registeredAccount.facilityId || DEFAULT_FACILITY_ID,
    };
    setStoredUser(appUser);

    // Keep Supabase cloud session synchronized if online
    supabase.auth
      .signInWithPassword({ email: cleanInput, password: cleanPass })
      .catch(() => {});

    return { success: true, user: appUser };
  }

  // 1. Fast-timeout Supabase Auth check (with 2.5s maximum timeout to prevent hanging)
  try {
    const supabaseAuthPromise = supabase.auth.signInWithPassword({
      email: cleanInput,
      password: cleanPass,
    });

    const timeoutPromise = new Promise<{ data: { user: null }; error: Error }>(
      (resolve) =>
        setTimeout(
          () =>
            resolve({ data: { user: null }, error: new Error("Auth timeout") }),
          2500,
        ),
    );

    const { data, error } = await Promise.race([
      supabaseAuthPromise,
      timeoutPromise,
    ]);

    if (data?.user && !error) {
      const userMeta = data.user.user_metadata || {};
      if (userMeta.role === "student") {
        return {
          success: false,
          error: "Student accounts are not permitted to sign in.",
        };
      }
      let profile: {
        role?: string | null;
        facility_id?: string | null;
      } | null = null;
      try {
        const { data: profileData } = await supabase
          .from("profiles")
          .select("role, facility_id")
          .eq("id", data.user.id)
          .maybeSingle();
        profile = profileData;
      } catch {
        // User metadata and local defaults provide an offline fallback.
      }
      const resolvedRole = profile?.role || userMeta.role || "staff";
      const role = normalizeUserRole(resolvedRole);
      const facilityId =
        profile?.facility_id || userMeta.facility_id || DEFAULT_FACILITY_ID;

      const appUser: AppUser = {
        id: data.user.id,
        email: data.user.email || cleanInput,
        role,
        facilityId,
        fullName:
          userMeta.full_name ||
          userMeta.name ||
          (role === "admin" ? "Property Custodian" : "Staff"),
      };

      setStoredUser(appUser);
      return { success: true, user: appUser };
    }
  } catch {
    // Supabase unreachable or network issue
  }

  // Strict Security Rejection: Random, unauthorized, or invalid credentials are blocked
  return {
    success: false,
    error:
      "Access denied: Unrecognized employee credentials. Please register with an authorized KM100 passkey or sign in with your registered account.",
  };
}

export async function logoutCurrentSession(): Promise<void> {
  try {
    await supabase.auth.signOut();
  } catch {
    // Best effort
  }
  setStoredUser(null);
}

export async function updateUserProfile(params: {
  fullName?: string;
  email?: string;
  newPassword?: string;
}): Promise<{ success: boolean; user?: AppUser; error?: string }> {
  const current = getStoredUser();
  if (!current) return { success: false, error: "No user signed in" };

  const trimmedName = params.fullName?.trim();
  const trimmedEmail = params.email?.trim().toLowerCase();
  const currentEmail = current.email.trim().toLowerCase();
  const isEmailChanged = Boolean(trimmedEmail && trimmedEmail !== currentEmail);
  const trimmedPass = params.newPassword?.trim();

  if (isEmailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail!)) {
    return {
      success: false,
      error: "Please enter a valid email address.",
    };
  }

  if (isEmailChanged) {
    const accounts = readRegisteredAccounts();
    if (
      accounts.some(
        (a) =>
          a.email.trim().toLowerCase() === trimmedEmail &&
          a.email.trim().toLowerCase() !== currentEmail,
      )
    ) {
      return {
        success: false,
        error: "An account with this email already exists.",
      };
    }

    try {
      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("id")
        .ilike("email", trimmedEmail!)
        .maybeSingle();
      if (existingProfile && existingProfile.id !== current.id) {
        return {
          success: false,
          error: "An account with this email already exists.",
        };
      }
    } catch {
      // Offline fallback
    }
  }

  if (
    trimmedPass &&
    (trimmedPass.length < 8 ||
      !/[a-z]/.test(trimmedPass) ||
      !/[A-Z]/.test(trimmedPass) ||
      !/\d/.test(trimmedPass))
  ) {
    return {
      success: false,
      error:
        "Password must be at least 8 characters and include uppercase, lowercase, and numbers.",
    };
  }

  try {
    // 1. Supabase Auth and database sync
    const updatePayload: any = {};
    if (trimmedPass) updatePayload.password = trimmedPass;
    if (trimmedName) updatePayload.data = { full_name: trimmedName };
    if (isEmailChanged && trimmedEmail) updatePayload.email = trimmedEmail;

    if (Object.keys(updatePayload).length > 0) {
      const { error: authUpdateError } =
        await supabase.auth.updateUser(updatePayload);
      if (authUpdateError) {
        const msg = authUpdateError.message || "";
        const isSessionMissing = /session missing|not logged in/i.test(msg);
        if (!isSessionMissing) {
          return { success: false, error: msg };
        }
      }

      if (trimmedName || isEmailChanged) {
        const profileUpdates: Record<string, string> = {
          updated_at: new Date().toISOString(),
        };
        if (trimmedName) profileUpdates.full_name = trimmedName;
        if (isEmailChanged && trimmedEmail) profileUpdates.email = trimmedEmail;
        await supabase
          .from("profiles")
          .update(profileUpdates)
          .eq("id", current.id);
      }
    }
  } catch (err) {
    console.warn("Supabase profile update warning:", err);
  }

  // 2. Update local registered accounts store if user is in registered list
  try {
    const accounts = readRegisteredAccounts();
    const idx = accounts.findIndex(
      (a) => a.email.trim().toLowerCase() === currentEmail,
    );
    if (idx !== -1) {
      const salt = accounts[idx].salt || createSalt();
      const updatedAccount = { ...accounts[idx], salt };
      if (trimmedName) updatedAccount.fullName = trimmedName;
      if (isEmailChanged && trimmedEmail) updatedAccount.email = trimmedEmail;
      if (trimmedPass) {
        updatedAccount.passwordHash = await hashPassword(trimmedPass, salt);
      }
      accounts[idx] = updatedAccount;
      writeRegisteredAccounts(accounts);
    }
  } catch {
    // Storage write warning ignored
  }

  // 3. Update current session
  const updatedUser: AppUser = {
    ...current,
    email: isEmailChanged && trimmedEmail ? trimmedEmail : current.email,
    fullName: trimmedName || current.fullName,
  };
  setStoredUser(updatedUser);

  return { success: true, user: updatedUser };
}

export async function sendPasswordResetEmail(
  email: string,
): Promise<{ success: boolean; error?: string }> {
  const cleanEmail = (email || "").trim().toLowerCase();
  if (!cleanEmail) {
    return {
      success: false,
      error: "Please enter your registered employee email.",
    };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, error: "Please enter a valid email address." };
  }

  try {
    const redirectTo = window.location.origin;
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Unable to connect to Supabase auth service.",
    };
  }
}

export async function completePasswordRecovery(
  newPassword: string,
): Promise<{ success: boolean; user?: AppUser; error?: string }> {
  const cleanPass = (newPassword || "").trim();
  if (
    cleanPass.length < 8 ||
    !/[a-z]/.test(cleanPass) ||
    !/[A-Z]/.test(cleanPass) ||
    !/\d/.test(cleanPass)
  ) {
    return {
      success: false,
      error:
        "Password must be at least 8 characters and include uppercase, lowercase, and numbers.",
    };
  }

  try {
    const { data, error } = await supabase.auth.updateUser({
      password: cleanPass,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    const user = data.user;
    const userMeta = user?.user_metadata || {};
    const email = user?.email || "staff@km100.edu.ph";

    let profile: { role?: string | null; facility_id?: string | null } | null =
      null;
    if (user?.id) {
      try {
        const { data: profileData } = await supabase
          .from("profiles")
          .select("role, facility_id")
          .eq("id", user.id)
          .maybeSingle();
        profile = profileData;
      } catch {
        // Fallback to metadata if offline
      }
    }

    const role: UserRole = normalizeUserRole(
      profile?.role || userMeta.role || "staff",
    );

    const appUser: AppUser = {
      id: user?.id || `usr-${role}-${Date.now().toString(36)}`,
      email,
      role,
      facilityId:
        profile?.facility_id || userMeta.facility_id || DEFAULT_FACILITY_ID,
      fullName:
        userMeta.full_name ||
        userMeta.name ||
        (role === "admin" ? "Property Custodian" : "Staff"),
    };

    // Synchronize local registered accounts if found
    try {
      const accounts = readRegisteredAccounts();
      const cleanEmail = appUser.email.trim().toLowerCase();
      const idx = accounts.findIndex(
        (a) => a.email.trim().toLowerCase() === cleanEmail,
      );
      if (idx !== -1) {
        const salt = accounts[idx].salt || createSalt();
        accounts[idx] = {
          ...accounts[idx],
          salt,
          passwordHash: await hashPassword(cleanPass, salt),
        };
        writeRegisteredAccounts(accounts);
      }
    } catch {
      // Storage warning ignored
    }

    setStoredUser(appUser);
    return { success: true, user: appUser };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update password.",
    };
  }
}

/**
 * Lists institutional staff and custodian accounts from Supabase profiles,
 * local registered accounts, and pre-configured demo accounts.
 */
export async function listInstitutionalStaff(): Promise<AuditStaffMember[]> {
  const byEmail = new Map<string, AuditStaffMember>();

  const upsertMember = (member: AuditStaffMember) => {
    const key = member.email.trim().toLowerCase();
    if (!key) return;
    const existing = byEmail.get(key);
    if (!existing) {
      byEmail.set(key, member);
    } else if (
      member.fullName &&
      existing.fullName === existing.email &&
      member.fullName !== member.email
    ) {
      byEmail.set(key, member);
    }
  };

  // 1. Supabase cloud profiles
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, email, full_name, role, facility_id")
      .order("full_name", { ascending: true });

    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (!row?.email) continue;
        upsertMember({
          id: row.id || `prof-${row.email}`,
          email: row.email,
          fullName: row.full_name || row.email,
          role: normalizeUserRole(row.role),
          facilityId: row.facility_id || DEFAULT_FACILITY_ID,
        });
      }
    }
  } catch {
    // Cloud unavailable; fall back to local accounts
  }

  // 2. Local registered accounts
  for (const acc of readRegisteredAccounts()) {
    upsertMember({
      id: acc.id,
      email: acc.email,
      fullName: acc.fullName || acc.email,
      role: normalizeUserRole(acc.role),
      facilityId: acc.facilityId || DEFAULT_FACILITY_ID,
    });
  }

  // 3. Pre-configured institutional accounts
  for (const demo of DEMO_STAFF_ACCOUNTS) {
    upsertMember({
      id: `demo-${demo.role}-${demo.email}`,
      email: demo.email,
      fullName: demo.name,
      role: demo.role,
    });
  }

  return Array.from(byEmail.values()).sort((a, b) =>
    a.fullName.localeCompare(b.fullName),
  );
}
