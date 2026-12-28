import React, { useState } from "react";
import {
  X,
  User,
  Lock,
  Eye,
  EyeOff,
  Shield,
  CheckCircle2,
  Check,
  UserPlus,
  Edit,
  Trash2,
} from "lucide-react";
import {
  AppUser,
  AuditStaffMember,
  DEFAULT_FACILITIES,
  DEFAULT_FACILITY_ID,
} from "../types/inventory";
import {
  updateUserProfile,
  provisionAccountByCustodian,
  updateEmployeeAccountByCustodian,
  deleteEmployeeAccountByCustodian,
  listInstitutionalStaff,
} from "../utils/auth";

interface Props {
  isOpen: boolean;
  currentUser: AppUser;
  onClose: () => void;
  onUserUpdated: (updatedUser: AppUser) => void;
  onPasswordChanged?: () => void;
}

export const UserProfileModal: React.FC<Props> = ({
  isOpen,
  currentUser,
  onClose,
  onUserUpdated,
  onPasswordChanged,
}) => {
  const [activeTab, setActiveTab] = useState<"profile" | "accounts">("profile");
  const [fullName, setFullName] = useState(currentUser.fullName || "");
  const [email, setEmail] = useState(currentUser.email || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Custodian account provisioning state (Admin only)
  const [staffMembers, setStaffMembers] = useState<AuditStaffMember[]>([]);
  const [empName, setEmpName] = useState("");
  const [empEmail, setEmpEmail] = useState("");
  const [empCompany, setEmpCompany] = useState(DEFAULT_FACILITY_ID);
  const [empRole, setEmpRole] = useState<"staff" | "instructor">("staff");
  const [empPassword, setEmpPassword] = useState("");
  const [showEmpPassword, setShowEmpPassword] = useState(false);
  const [isCreatingAccount, setIsCreatingAccount] = useState(false);
  const [accountErrorMsg, setAccountErrorMsg] = useState("");
  const [accountSuccessMsg, setAccountSuccessMsg] = useState("");
  const [editingMemberEmail, setEditingMemberEmail] = useState<string | null>(
    null,
  );
  const [editMemberName, setEditMemberName] = useState("");
  const [editMemberCompany, setEditMemberCompany] =
    useState(DEFAULT_FACILITY_ID);
  const [editMemberRole, setEditMemberRole] = useState<"staff" | "instructor">(
    "staff",
  );
  const [isSavingMember, setIsSavingMember] = useState(false);
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState<string | null>(
    null,
  );
  const [isDeletingMember, setIsDeletingMember] = useState(false);

  // Reset draft fields whenever opened or currentUser changes
  React.useEffect(() => {
    if (isOpen) {
      setActiveTab("profile");
      setFullName(currentUser.fullName || "");
      setEmail(currentUser.email || "");
      setNewPassword("");
      setConfirmPassword("");
      setShowPassword(false);
      setShowConfirmPassword(false);
      setErrorMsg("");
      setSuccessMsg("");
      setEmpName("");
      setEmpEmail("");
      setEmpCompany(DEFAULT_FACILITY_ID);
      setEmpRole("staff");
      setEmpPassword("");
      setShowEmpPassword(false);
      setAccountErrorMsg("");
      setAccountSuccessMsg("");
      setEditingMemberEmail(null);
      setConfirmDeleteEmail(null);
      if (currentUser.role === "admin") {
        listInstitutionalStaff()
          .then(setStaffMembers)
          .catch(() => {});
      }
    }
  }, [isOpen, currentUser]);

  // Close modal on Escape key press
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const requirements = [
    { label: "A minimum of 8 characters", met: newPassword.length >= 8 },
    {
      label: "Lower and uppercase letters",
      met: /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword),
    },
    { label: "At least 1 number", met: /\d/.test(newPassword) },
    { label: "At least 1 symbol", met: /[^A-Za-z0-9]/.test(newPassword) },
  ];
  const metRequirements = requirements.filter((item) => item.met).length;
  const isPasswordMet = metRequirements === requirements.length;
  const passwordsMatch =
    newPassword.length > 0 && newPassword === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!fullName.trim()) {
      setErrorMsg("Full name cannot be empty.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }

    if (newPassword) {
      if (!isPasswordMet) {
        setErrorMsg(
          "Password must satisfy all security requirements (minimum 8 characters with letters, numbers, and symbols).",
        );
        return;
      }
      if (newPassword !== confirmPassword) {
        setErrorMsg("Passwords do not match. Please re-enter them.");
        return;
      }
    }

    const isChangingPassword = Boolean(newPassword && newPassword.trim());

    setIsLoading(true);
    try {
      const res = await updateUserProfile({
        fullName: fullName.trim(),
        email: email.trim(),
        newPassword: isChangingPassword ? newPassword.trim() : undefined,
      });

      if (res.success && res.user) {
        if (isChangingPassword) {
          setSuccessMsg(
            "Password updated successfully! Signing you out to verify your new password...",
          );
          setTimeout(() => {
            onClose();
            if (onPasswordChanged) {
              onPasswordChanged();
            }
          }, 1100);
        } else {
          setSuccessMsg("Account updated successfully!");
          onUserUpdated(res.user);
          setTimeout(() => {
            onClose();
          }, 900);
        }
      } else {
        setErrorMsg(res.error || "Failed to update account.");
      }
    } catch {
      setErrorMsg("An unexpected error occurred while saving.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4 sm:space-y-5 max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-700 dark:text-primary-400">
              {activeTab === "accounts" ? (
                <UserPlus size={18} />
              ) : (
                <User size={18} />
              )}
            </div>
            <div>
              <h2
                id="profile-modal-title"
                className="text-base font-heading font-bold text-slate-900 dark:text-white leading-tight"
              >
                {activeTab === "accounts"
                  ? "Employee Accounts"
                  : "Account Settings"}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeTab === "accounts"
                  ? "Create staff & instructor credentials and view active personnel"
                  : "Update your display name and security credentials"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close profile settings"
            className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* User Identity Info */}
        <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between">
          <div className="min-w-0">
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider">
              Signed-in Email
            </div>
            <div className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
              {currentUser.email}
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold ${
              currentUser.role === "admin"
                ? "bg-primary-100 text-primary-800 dark:bg-primary-950/80 dark:text-primary-300"
                : "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200"
            }`}
          >
            {currentUser.role === "admin" ? (
              <Shield
                size={13}
                className="text-primary-700 dark:text-primary-400"
              />
            ) : (
              <User size={13} />
            )}
            {currentUser.role === "admin" ? "Admin / Custodian" : "Staff"}
          </span>
        </div>

        {/* Admin Tabs */}
        {currentUser.role === "admin" && (
          <div
            role="tablist"
            aria-label="Account settings sections"
            className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "profile"}
              onClick={() => {
                setActiveTab("profile");
                setErrorMsg("");
                setSuccessMsg("");
              }}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === "profile"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm font-bold"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <User size={13} />
              <span>Profile</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "accounts"}
              onClick={() => {
                setActiveTab("accounts");
                setAccountErrorMsg("");
                setAccountSuccessMsg("");
                listInstitutionalStaff()
                  .then(setStaffMembers)
                  .catch(() => {});
              }}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === "accounts"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm font-bold"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <UserPlus
                size={13}
                className={
                  activeTab === "accounts"
                    ? "text-primary-700 dark:text-primary-400"
                    : "text-slate-500 dark:text-slate-400"
                }
              />
              <span>Accounts</span>
            </button>
          </div>
        )}

        {/* Tab 1: Profile & Personal Password */}
        {activeTab === "profile" && (
          <>
            {/* Alerts */}
            {errorMsg && (
              <div
                role="alert"
                className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300"
              >
                {errorMsg}
              </div>
            )}
            {successMsg && (
              <div
                role="status"
                className="p-3 bg-primary-50 dark:bg-primary-950/40 border border-primary-200 dark:border-primary-900/50 rounded-xl text-xs font-semibold text-primary-800 dark:text-primary-300 flex items-center gap-2"
              >
                <CheckCircle2 size={16} />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Form */}
            <form
              onSubmit={handleSubmit}
              className="space-y-4 text-xs sm:text-sm"
            >
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Full Name / Display Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Property Custodian"
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-500/40 text-slate-900 dark:text-slate-100 transition-colors"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Email / Gmail Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-500/40 text-slate-900 dark:text-slate-100 transition-colors"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="font-semibold text-slate-700 dark:text-slate-300 mb-0.5 flex items-center gap-1.5">
                  <Lock size={14} className="text-primary-700" />
                  <span>Change Personal Password</span>
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    (optional)
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  Leave blank to keep your current password. For security,
                  changing your password will automatically sign you out so you
                  can sign in with your new password.
                </p>

                {/* New Password Field */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Create a strong password"
                        className="w-full pl-3 pr-10 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-500/40 text-slate-900 dark:text-slate-100 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((p) => !p)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 dark:text-slate-400 hover:text-slate-600 cursor-pointer"
                        title={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? (
                          <Eye size={16} />
                        ) : (
                          <EyeOff size={16} />
                        )}
                      </button>
                    </div>

                    {/* Password Strength Meter Bar */}
                    {newPassword && (
                      <>
                        <div className="mt-2 flex gap-1" aria-hidden="true">
                          {requirements.map((item, index) => (
                            <span
                              key={item.label}
                              className={`h-1 flex-1 rounded-full transition-colors ${
                                index < metRequirements
                                  ? isPasswordMet
                                    ? "bg-emerald-600"
                                    : "bg-primary-500"
                                  : "bg-slate-200 dark:bg-slate-700"
                              }`}
                            />
                          ))}
                        </div>

                        {/* Requirements Checklist */}
                        <ul className="mt-2 space-y-1">
                          {requirements.map((item) => (
                            <li
                              key={item.label}
                              className={`flex items-center gap-1.5 text-xs transition-colors ${
                                item.met
                                  ? isPasswordMet
                                    ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                                    : "text-primary-800 dark:text-primary-300 font-semibold"
                                  : "text-slate-500 dark:text-slate-400"
                              }`}
                            >
                              {item.met ? (
                                <Check
                                  size={13}
                                  className={`shrink-0 ${
                                    isPasswordMet
                                      ? "text-emerald-700 dark:text-emerald-400"
                                      : "text-primary-700 dark:text-primary-400"
                                  }`}
                                />
                              ) : (
                                <span className="h-3 w-3 rounded-full border border-slate-300 dark:border-slate-600 shrink-0" />
                              )}
                              <span>{item.label}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>

                  {/* Confirm Password Field */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your new password"
                        className="w-full pl-3 pr-10 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-500/40 text-slate-900 dark:text-slate-100 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((p) => !p)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 dark:text-slate-400 hover:text-slate-600 cursor-pointer"
                        title={
                          showConfirmPassword
                            ? "Hide password"
                            : "Show password"
                        }
                      >
                        {showConfirmPassword ? (
                          <Eye size={16} />
                        ) : (
                          <EyeOff size={16} />
                        )}
                      </button>
                    </div>

                    {/* Match Indicator */}
                    {confirmPassword && (
                      <div className="mt-1.5">
                        {passwordsMatch ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-800 dark:text-primary-300">
                            <Check size={13} /> Passwords match
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500">
                            <X size={13} /> Passwords do not match
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isLoading}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isLoading ||
                    (newPassword ? !isPasswordMet || !passwordsMatch : false)
                  }
                  className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-primary-700 hover:bg-primary-800 text-white shadow-sm transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isLoading ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </>
        )}

        {/* Tab 2: Custodian Employee Account Provisioning */}
        {activeTab === "accounts" && currentUser.role === "admin" && (
          <div className="space-y-4">
            {accountErrorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-xs font-medium text-rose-700 dark:text-rose-400">
                {accountErrorMsg}
              </div>
            )}
            {accountSuccessMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                <CheckCircle2 size={15} className="shrink-0" />
                <span>{accountSuccessMsg}</span>
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAccountErrorMsg("");
                setAccountSuccessMsg("");
                setIsCreatingAccount(true);
                try {
                  const res = await provisionAccountByCustodian({
                    fullName: empName,
                    email: empEmail,
                    password: empPassword,
                    role:
                      empCompany === DEFAULT_FACILITY_ID ? empRole : "staff",
                    facilityId: empCompany,
                  });
                  if (res.success && res.user) {
                    setAccountSuccessMsg(
                      `Created account for ${res.user.fullName} (${res.user.email}).`,
                    );
                    setEmpName("");
                    setEmpEmail("");
                    setEmpPassword("");
                    listInstitutionalStaff()
                      .then(setStaffMembers)
                      .catch(() => {});
                  } else {
                    setAccountErrorMsg(
                      res.error || "Unable to create employee account.",
                    );
                  }
                } finally {
                  setIsCreatingAccount(false);
                }
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={empName}
                    onChange={(e) => setEmpName(e.target.value)}
                    placeholder="Juan Dela Cruz"
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Work Email
                  </label>
                  <input
                    type="email"
                    required
                    value={empEmail}
                    onChange={(e) => setEmpEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Company
                  </label>
                  <select
                    value={empCompany}
                    onChange={(e) => {
                      const next = e.target.value;
                      setEmpCompany(next);
                      if (next !== DEFAULT_FACILITY_ID) setEmpRole("staff");
                    }}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  >
                    {DEFAULT_FACILITIES.map((fac) => (
                      <option key={fac.id} value={fac.id}>
                        {fac.fullName || fac.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Role
                  </label>
                  <select
                    disabled={empCompany !== DEFAULT_FACILITY_ID}
                    value={
                      empCompany === DEFAULT_FACILITY_ID ? empRole : "staff"
                    }
                    onChange={(e) =>
                      setEmpRole(e.target.value as "staff" | "instructor")
                    }
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500/40 disabled:opacity-60"
                  >
                    <option value="staff">Staff</option>
                    {empCompany === DEFAULT_FACILITY_ID && (
                      <option value="instructor">Training Instructor</option>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Temporary Password
                </label>
                <div className="relative">
                  <input
                    type={showEmpPassword ? "text" : "password"}
                    required
                    value={empPassword}
                    onChange={(e) => setEmpPassword(e.target.value)}
                    placeholder="Min 8 chars, upper, lower & number"
                    className="w-full px-3 pr-10 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmpPassword((prev) => !prev)}
                    aria-label={
                      showEmpPassword ? "Hide password" : "Show password"
                    }
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-700 dark:text-slate-400 cursor-pointer"
                  >
                    {showEmpPassword ? <Eye size={15} /> : <EyeOff size={15} />}
                  </button>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={isCreatingAccount}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-primary-700 hover:bg-primary-800 text-white shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                >
                  <UserPlus size={14} />
                  <span>
                    {isCreatingAccount
                      ? "Creating..."
                      : "Create Employee Account"}
                  </span>
                </button>
              </div>
            </form>

            {/* Registered Staff Directory */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Registered Personnel ({staffMembers.length})
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                {staffMembers.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500 dark:text-slate-400 text-center">
                    No personnel accounts found yet.
                  </p>
                ) : (
                  staffMembers.map((m) => {
                    const isEditing = editingMemberEmail === m.email;
                    const isConfirmingDelete = confirmDeleteEmail === m.email;
                    const fac = DEFAULT_FACILITIES.find(
                      (f) => f.id === (m.facilityId || DEFAULT_FACILITY_ID),
                    );
                    const isAdminMember = m.role === "admin";

                    return (
                      <div key={m.id} className="px-3 py-2 text-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                              {m.fullName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {m.email}
                              {fac ? ` · ${fac.shortName || fac.code}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="rounded-md bg-slate-200/80 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold capitalize text-slate-700 dark:text-slate-200">
                              {isAdminMember ? "Custodian" : m.role}
                            </span>
                            {!isAdminMember && (
                              <>
                                <button
                                  type="button"
                                  title={`Edit ${m.fullName}`}
                                  aria-label={`Edit ${m.fullName}`}
                                  onClick={() => {
                                    setConfirmDeleteEmail(null);
                                    setAccountErrorMsg("");
                                    setAccountSuccessMsg("");
                                    if (isEditing) {
                                      setEditingMemberEmail(null);
                                    } else {
                                      const facId =
                                        m.facilityId || DEFAULT_FACILITY_ID;
                                      setEditingMemberEmail(m.email);
                                      setEditMemberName(m.fullName);
                                      setEditMemberCompany(facId);
                                      setEditMemberRole(
                                        facId === DEFAULT_FACILITY_ID &&
                                          m.role === "instructor"
                                          ? "instructor"
                                          : "staff",
                                      );
                                    }
                                  }}
                                  className="p-1 rounded-lg text-slate-500 hover:text-primary-700 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-700 transition-colors cursor-pointer"
                                >
                                  <Edit size={13} />
                                </button>
                                <button
                                  type="button"
                                  title={`Delete ${m.fullName}`}
                                  aria-label={`Delete ${m.fullName}`}
                                  onClick={() => {
                                    setEditingMemberEmail(null);
                                    setAccountErrorMsg("");
                                    setAccountSuccessMsg("");
                                    setConfirmDeleteEmail(
                                      isConfirmingDelete ? null : m.email,
                                    );
                                  }}
                                  className="p-1 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/70 space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={editMemberName}
                                onChange={(e) =>
                                  setEditMemberName(e.target.value)
                                }
                                aria-label="Edit employee full name"
                                placeholder="Full Name"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                              />
                              <select
                                value={editMemberCompany}
                                aria-label="Edit employee company"
                                onChange={(e) => {
                                  const next = e.target.value;
                                  setEditMemberCompany(next);
                                  if (next !== DEFAULT_FACILITY_ID) {
                                    setEditMemberRole("staff");
                                  }
                                }}
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                              >
                                {DEFAULT_FACILITIES.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.shortName || f.name}
                                  </option>
                                ))}
                              </select>
                              <select
                                disabled={
                                  editMemberCompany !== DEFAULT_FACILITY_ID
                                }
                                value={
                                  editMemberCompany === DEFAULT_FACILITY_ID
                                    ? editMemberRole
                                    : "staff"
                                }
                                aria-label="Edit employee role"
                                onChange={(e) =>
                                  setEditMemberRole(
                                    e.target.value as "staff" | "instructor",
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary-500/40 disabled:opacity-60"
                              >
                                <option value="staff">Staff</option>
                                {editMemberCompany === DEFAULT_FACILITY_ID && (
                                  <option value="instructor">
                                    Training Instructor
                                  </option>
                                )}
                              </select>
                            </div>
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingMemberEmail(null)}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isSavingMember}
                                onClick={async () => {
                                  setAccountErrorMsg("");
                                  setAccountSuccessMsg("");
                                  setIsSavingMember(true);
                                  try {
                                    const res =
                                      await updateEmployeeAccountByCustodian({
                                        id: m.id,
                                        email: m.email,
                                        fullName: editMemberName,
                                        role:
                                          editMemberCompany ===
                                          DEFAULT_FACILITY_ID
                                            ? editMemberRole
                                            : "staff",
                                        facilityId: editMemberCompany,
                                      });
                                    if (res.success) {
                                      setEditingMemberEmail(null);
                                      setAccountSuccessMsg(
                                        `Updated account for ${editMemberName.trim()}.`,
                                      );
                                      listInstitutionalStaff()
                                        .then(setStaffMembers)
                                        .catch(() => {});
                                    } else {
                                      setAccountErrorMsg(
                                        res.error ||
                                          "Unable to update employee account.",
                                      );
                                    }
                                  } finally {
                                    setIsSavingMember(false);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-primary-700 hover:bg-primary-800 text-white disabled:opacity-50 cursor-pointer"
                              >
                                {isSavingMember ? "Saving..." : "Save"}
                              </button>
                            </div>
                          </div>
                        )}

                        {isConfirmingDelete && (
                          <div className="pt-2 border-t border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2 bg-rose-50/70 dark:bg-rose-950/30 -mx-1 px-2 py-1.5 rounded-lg">
                            <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                              Delete {m.fullName}? This removes their access.
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteEmail(null)}
                                className="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isDeletingMember}
                                onClick={async () => {
                                  setAccountErrorMsg("");
                                  setAccountSuccessMsg("");
                                  setIsDeletingMember(true);
                                  try {
                                    const res =
                                      await deleteEmployeeAccountByCustodian({
                                        id: m.id,
                                        email: m.email,
                                      });
                                    if (res.success) {
                                      setConfirmDeleteEmail(null);
                                      setStaffMembers((prev) =>
                                        prev.filter(
                                          (item) =>
                                            item.email.toLowerCase() !==
                                            m.email.toLowerCase(),
                                        ),
                                      );
                                      setAccountSuccessMsg(
                                        `Deleted account for ${m.fullName}.`,
                                      );
                                      listInstitutionalStaff()
                                        .then(setStaffMembers)
                                        .catch(() => {});
                                    } else {
                                      setAccountErrorMsg(
                                        res.error ||
                                          "Unable to delete employee account.",
                                      );
                                    }
                                  } finally {
                                    setIsDeletingMember(false);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50 cursor-pointer"
                              >
                                {isDeletingMember ? "Deleting..." : "Delete"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
