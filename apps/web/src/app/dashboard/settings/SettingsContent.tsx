"use client";

import React, { useState, useEffect, FormEvent } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { signOut } from "next-auth/react";
import { SignOutButton } from "@clerk/nextjs";
import { useAuthMode } from "@/components/auth/AuthModeContext";
import {
  User,
  Shield,
  Bell,
  Palette,
  Trash2,
  LogOut,
  Save,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Mail,
  Lock,
  Eye,
  EyeOff,
  GitBranch,
  RotateCcw,
  X,
  Activity,
} from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { cn, componentStyles } from "@/lib/design-system";
import { validatePassword, PASSWORD_REQUIREMENTS } from "@/lib/password";

type Tab = "account" | "security" | "notifications" | "appearance" | "danger";

const PREFERENCES_KEY = "cloudscale.ui-preferences.v1";

type UiPreferences = {
  theme: "system" | "light" | "dark";
  compactMode: boolean;
};

function loadPreferences(): UiPreferences | null {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return {
      theme: parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system" ? parsed.theme : "system",
      compactMode: typeof parsed.compactMode === "boolean" ? parsed.compactMode : false,
    };
  } catch {
    return null;
  }
}

function savePreferences(prefs: UiPreferences) {
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export default function SettingsContent({ managedIdentity }: { managedIdentity: boolean }) {
  const { clerkConfigured } = useAuthMode();
  const [activeTab, setActiveTab] = useState<Tab>("account");
  const [isLoading, setIsLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  
  // Account form
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  
  // Security form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  
  // Notifications
  const [deploymentNotifications, setDeploymentNotifications] = useState(false);
  const [notificationBusy, setNotificationBusy] = useState(true);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [notificationError, setNotificationError] = useState("");
  const [deliveries, setDeliveries] = useState<{id: string; projectName: string; outcome: string; state: string; createdAt: string}[]>([]);
  
  // Appearance
  const [deletionPassword, setDeletionPassword] = useState("");
  const [theme, setTheme] = useState<"system" | "light" | "dark">("system");
  const [compactMode, setCompactMode] = useState(false);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const themeOptions = [
    { value: "system", label: "System", description: "Match OS preference" },
    { value: "light", label: "Light", description: "Always use light mode" },
    { value: "dark", label: "Dark", description: "Always use dark mode" },
  ] as const;

  useEffect(() => {
    const stored = loadPreferences();
    if (stored) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTheme(stored.theme);
      setCompactMode(stored.compactMode);
    }
    setPrefsLoaded(true);
  }, []);

  useEffect(() => {
    if (!prefsLoaded) return;
    savePreferences({ theme, compactMode });
    document.documentElement.dataset.workspaceCompact = String(compactMode);
    document.documentElement.dataset.workspaceThemePreference = theme;
    const apply = () => {
      const effective =
        theme === "system"
          ? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
          : theme;
      document.documentElement.dataset.workspaceTheme = effective;
    };
    apply();
    if (theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: light)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
  }, [prefsLoaded, theme, compactMode]);

  useEffect(() => {
    if (activeTab !== "notifications") return;
    const controller = new AbortController();
    fetch("/api/auth/notification-preferences", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Unable to load notification preferences.");
        const data = await response.json();
        setDeploymentNotifications(data.deploymentNotifications);
        setEmailConfigured(data.emailConfigured);
        setDeliveries(data.deliveries);
        setNotificationError("");
      })
      .catch(error => { if (error.name !== "AbortError") setNotificationError("Unable to load notification preferences."); })
      .finally(() => { if (!controller.signal.aborted) setNotificationBusy(false); });
    return () => controller.abort();
  }, [activeTab]);

  async function updateDeploymentNotifications(enabled: boolean) {
    setNotificationBusy(true);
    setNotificationError("");
    try {
      const response = await fetch("/api/auth/notification-preferences", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deploymentNotifications: enabled }),
      });
      if (!response.ok) throw new Error("Unable to save notification preferences.");
      setDeploymentNotifications(enabled);
    } catch {
      setNotificationError("Unable to save your preference. Try again.");
    } finally {
      setNotificationBusy(false);
    }
  }

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchUser = async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data?.user) {
          setName(data.user.name || "");
          setEmail(data.user.email || "");
        }
      }
    } catch (error) {
      console.error("Failed to fetch user:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchUser();
  }, []);

  const handleAccountUpdate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/auth/update-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to update profile");
      }
      showToast("Profile updated successfully", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update profile", "error");
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      showToast("Passwords do not match", "error");
      return;
    }
    const check = validatePassword(newPassword);
    if (!check.valid) {
      showToast(check.errors[0] || `Password must be at least ${PASSWORD_REQUIREMENTS.minLength} characters`, "error");
      return;
    }
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to change password");
      }
      showToast("Password changed successfully", "success");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await signOut({ callbackUrl: "/auth/signin" });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to change password", "error");
    }
  };

  const handleRevokeSessions = async () => {
    if (!confirm("Revoke all sessions? You will need to sign in again.")) return;
    try {
      const res = await fetch("/api/auth/revoke-sessions", { method: "POST" });
      if (!res.ok) throw new Error("Failed to revoke sessions");
      await signOut({ callbackUrl: "/auth/signin" });
    } catch {
      showToast("Failed to revoke sessions", "error");
    }
  };

  const handleDeleteAccount = async () => {
    const confirmText = "DELETE MY ACCOUNT";
    const input = prompt(`This action is irreversible. Type "${confirmText}" to confirm:`);
    if (input !== confirmText) return;
    
    if (!deletionPassword) return;
    try {
      const res = await fetch("/api/auth/delete-account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: deletionPassword }) });
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error ?? "Failed to delete account");
      }
      await signOut({ callbackUrl: "/" });
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Failed to delete account", "error");
    }
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode; description: string }[] = [
    { id: "account", label: "Account", icon: <User className="w-4 h-4" />, description: "Manage your profile and account settings" },
    { id: "security", label: "Security", icon: <Shield className="w-4 h-4" />, description: "Password, sessions, and authentication" },
    { id: "notifications", label: "Notifications", icon: <Bell className="w-4 h-4" />, description: "Configure email and deployment alerts" },
    { id: "appearance", label: "Appearance", icon: <Palette className="w-4 h-4" />, description: "Theme, layout, and display preferences" },
    { id: "danger", label: "Danger Zone", icon: <Trash2 className="w-4 h-4" />, description: "Irreversible destructive actions" },
  ];

  if (isLoading) {
    return <DashboardLayout title="Settings" description="Manage your CloudScale account."><p className="settings-loading" role="status"><Loader2 size={22} className="animate-spin" aria-hidden="true" /> Loading account settings…</p></DashboardLayout>;
  }

  const selected = tabs.find(tab => tab.id === activeTab);

  return (
    <DashboardLayout title="Settings" description="Manage your CloudScale account.">
      <div className="workspace-settings">
        <div className="workspace-settings-nav" role="group" aria-label="Settings sections">
          {tabs.map((tab) => <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id)}>{tab.icon}{tab.label}</button>)}
        </div>
        <div className="workspace-settings-heading">
          <div><h2>{selected?.label}</h2><p>{selected?.description}</p></div>
          {managedIdentity && clerkConfigured
            ? <SignOutButton redirectUrl="/"><button type="button"><LogOut size={16} aria-hidden="true" /> Sign Out</button></SignOutButton>
            : managedIdentity
              ? <Link href="/auth/clerk/sign-in"><LogOut size={16} aria-hidden="true" /> Sign In</Link>
              : <button type="button" onClick={() => void signOut({ callbackUrl: "/" })}><LogOut size={16} aria-hidden="true" /> Sign Out</button>}
        </div>
            {toast && (
              <motion.div
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className={cn(
                  "fixed top-4 right-4 z-50 flex items-center justify-between px-4 py-3 rounded-xl border",
                  "animate-in fade-in duration-200",
                  toast.type === "success"
                    ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                    : "bg-red-500/10 border-red-500/20 text-red-400"
                )}
              >
                <span className="flex items-center gap-2 text-sm">
                  {toast.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                  {toast.message}
                </span>
                <button type="button" aria-label="Dismiss message" onClick={() => setToast(null)} className="ml-4 p-1 hover:bg-white/10 rounded">
                  <X className="w-4 h-4" />
                </button>
              </motion.div>
            )}

            {/* Account Tab */}
            {managedIdentity && (activeTab === "account" || activeTab === "security" || activeTab === "danger") && (
              <section className={cn(componentStyles.card.base, "p-6")}>
                <h3 className="text-lg font-semibold text-white mb-3">Managed account identity</h3>
                <p className="text-sm text-zinc-400 mb-5">
                  {activeTab === "danger"
                    ? "Identity deletion disables sign-in. CloudScale project and deployment records require separate authorized cleanup. Delete projects through CloudScale before requesting account deletion."
                    : "Manage your name, verified email addresses, password, connected identities and active sessions in the secure account portal."}
                </p>
                <Link href="/dashboard/account" className={cn(componentStyles.button.primary, "inline-flex items-center gap-2")}>
                  <User size={16} aria-hidden="true" /> Manage identity and security
                </Link>
              </section>
            )}
            {!managedIdentity && activeTab === "account" && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                <div className={cn(componentStyles.card.base, componentStyles.card.hover, componentStyles.card.elevated, "p-6")}>
                  <h2 className="text-lg font-semibold text-white mb-6">Profile Information</h2>
                  <form onSubmit={handleAccountUpdate} className="space-y-4 max-w-md">
                    <div>
                      <label htmlFor="name" className="block text-sm font-medium text-zinc-300 mb-1.5">Full Name</label>
                      <div className="relative">
                        <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input
                          id="name"
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="John Doe"
                          className={cn(componentStyles.input.base, "pl-9")}
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="email" className="block text-sm font-medium text-zinc-300 mb-1.5">Email Address</label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input
                          id="email"
                          type="email"
                          value={email}
                          readOnly
                          aria-describedby="email-readonly-note"
                          placeholder="you@example.com"
                          className={cn(componentStyles.input.base, "pl-9 opacity-80 cursor-not-allowed")}
                        />
                      </div>
                      <p id="email-readonly-note" className="text-xs text-zinc-400 mt-1">Email changes require a separate verification flow.</p>
                    </div>
                    <motion.button
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      type="submit"
                      className={cn("flex items-center gap-2", componentStyles.button.primary)}
                    >
                      <Save className="w-4 h-4" />
                      Save Changes
                    </motion.button>
                  </form>
                </div>

                <div className={cn(componentStyles.card.base, componentStyles.card.hover, componentStyles.card.elevated, "p-6")}>
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-semibold text-white">GitHub connections</h2>
                      <p className="mt-1 text-sm text-zinc-400">Each project manages its own repository connection.</p>
                    </div>
                    <Link className={componentStyles.button.secondary} href="/dashboard/projects">
                      <GitBranch className="size-4" aria-hidden="true" /> Manage projects
                    </Link>
                  </div>
                </div>
              </motion.div>
            )}

            {/* Security Tab */}
            {!managedIdentity && activeTab === "security" && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                <div className={cn(componentStyles.card.base, componentStyles.card.hover, componentStyles.card.elevated, "p-6")}>
                  <h2 className="text-lg font-semibold text-white mb-6">Change Password</h2>
                  <form onSubmit={handlePasswordChange} className="space-y-4 max-w-md">
                    <div>
                      <label htmlFor="currentPassword" className="block text-sm font-medium text-zinc-300 mb-1.5">Current Password</label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input
                          id="currentPassword"
                          type={showCurrentPassword ? "text" : "password"}
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="••••••••"
                          className={cn(componentStyles.input.base, "pl-9 pr-12")}
                        />
                        <button
                          type="button"
                          aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                          onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 hover:text-white"
                        >
                          {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="newPassword" className="block text-sm font-medium text-zinc-300 mb-1.5">New Password</label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input
                          id="newPassword"
                          type={showNewPassword ? "text" : "password"}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="••••••••"
                          minLength={PASSWORD_REQUIREMENTS.minLength}
                          className={cn(componentStyles.input.base, "pl-9 pr-12")}
                        />
                        <button
                          type="button"
                          aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                          onClick={() => setShowNewPassword(!showNewPassword)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 hover:text-white"
                        >
                          {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1">Use at least {PASSWORD_REQUIREMENTS.minLength} characters with mixed case, a number, and a symbol.</p>
                    </div>
                    <div>
                      <label htmlFor="confirmPassword" className="block text-sm font-medium text-zinc-300 mb-1.5">Confirm New Password</label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input
                          id="confirmPassword"
                          type={showConfirmPassword ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="••••••••"
                          className={cn(componentStyles.input.base, "pl-9 pr-12")}
                        />
                        <button
                          type="button"
                          aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                          onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 hover:text-white"
                        >
                          {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <motion.button
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      type="submit"
                      className={cn("flex items-center gap-2", componentStyles.button.primary)}
                    >
                      <RotateCcw className="w-4 h-4" />
                      Update Password
                    </motion.button>
                  </form>
                </div>

                <div className={cn(componentStyles.card.base, componentStyles.card.hover, componentStyles.card.elevated, "p-6")}>
                  <h2 className="text-lg font-semibold text-white mb-4">Active Sessions</h2>
                  <div className="p-4 bg-[#1c1b19] border border-[#3d3935] rounded-md">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-md bg-[#e5cfaa]/15 border border-[#e5cfaa]/25 flex items-center justify-center">
                          <Activity className="w-5 h-5 text-[#e5cfaa]" />
                        </div>
                        <div>
                          <p className="font-medium text-white">Current Session</p>
                          <p className="text-xs text-zinc-500">This device · Active now</p>
                        </div>
                      </div>
                      <span className="px-2 py-1 text-xs font-medium bg-emerald-500/20 text-emerald-400 rounded-full">Current</span>
                    </div>
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleRevokeSessions}
                    className="mt-4 flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Revoke All Other Sessions
                  </motion.button>
                </div>
              </motion.div>
            )}

            {/* Notifications Tab */}
            {activeTab === "notifications" && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                <div className={cn(componentStyles.card.base, componentStyles.card.hover, componentStyles.card.elevated, "p-6")}>
                  <h2 className="text-lg font-semibold text-white mb-2">Email Notifications</h2>
                  <p className="text-xs text-zinc-400 mb-5">{emailConfigured ? "Your deployment email preference is saved to your account." : "Email delivery is currently unconfigured on this host. You can save your account preference for future delivery."}</p>
                  {notificationError && <p role="alert" className="text-sm text-red-300 mb-3">{notificationError}</p>}
                  <div className="space-y-4">
                        <div className="flex items-center justify-between p-4 bg-[#1c1b19] border border-[#3d3935] rounded-md">
                          <div>
                            <p className="font-medium text-white">Deployment Updates</p>
                            <p className="text-xs text-zinc-400 mt-0.5">Receive emails when a deployment starts running or fails.</p>
                          </div>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              aria-label="Deployment Updates"
                              checked={deploymentNotifications}
                              disabled={notificationBusy || Boolean(notificationError)}
                              onChange={(e) => void updateDeploymentNotifications(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="relative w-11 h-6 bg-[#2a2724] border border-[#524c44] rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-[#e5cfaa]/50 peer-checked:bg-[#e5cfaa] peer-checked:border-[#e5cfaa] transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-[18px] after:w-[18px] after:rounded-full after:bg-[#f4f0e9] peer-checked:after:bg-[#1a1611] peer-checked:after:translate-x-5 after:transition-transform"></div>
                          </label>
                        </div>
                    <p className="text-sm text-zinc-400">Account verification, sign-in codes and password recovery emails follow the security flow regardless of this preference.</p>
                    {deliveries.length > 0 && <div className="space-y-2">
                      <h3 className="font-medium text-white">Recent delivery history</h3>
                      {deliveries.map(delivery => <p key={delivery.id} className="text-sm text-zinc-400">
                        {delivery.projectName} · {delivery.outcome === "RUNNING" ? "Running" : "Failed"} · {delivery.state.toLowerCase()} · {new Date(delivery.createdAt).toLocaleString()}
                      </p>)}
                    </div>}
                  </div>
                </div>
              </motion.div>
            )}

            {/* Appearance Tab */}
            {activeTab === "appearance" && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                <div className={cn(componentStyles.card.base, componentStyles.card.hover, componentStyles.card.elevated, "p-6")}>
                  <h2 className="text-lg font-semibold text-white mb-2">Theme</h2>
                  <p className="text-xs text-zinc-400 mb-5">Saved locally in this browser and applied immediately across workspace screens.</p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {themeOptions.map((option) => (
                      <motion.button
                        key={option.value}
                        type="button"
                        aria-pressed={theme === option.value}
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => setTheme(option.value)}
                        className={cn(
                          "p-6 rounded-md border transition-[border-color,background-color,transform] duration-200 text-left",
                          theme === option.value
                            ? "border-[#e5cfaa] bg-[#e5cfaa]/10"
                            : "border-[#3d3935] hover:border-[#6e6456] hover:bg-[#23211e]"
                        )}
                      >
                        <p className="font-medium text-white">{option.label}</p>
                        <p className="text-xs text-zinc-500 mt-1">{option.description}</p>
                      </motion.button>
                    ))}
                  </div>
                </div>

                <div className={cn(componentStyles.card.base, componentStyles.card.hover, componentStyles.card.elevated, "p-6")}>
                  <h2 className="text-lg font-semibold text-white mb-6">Layout</h2>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 bg-[#1c1b19] border border-[#3d3935] rounded-md">
                      <div>
                        <p className="font-medium text-white">Compact Mode</p>
                        <p className="text-xs text-zinc-400 mt-0.5">Reduce spacing for denser information display</p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          aria-label="Compact mode"
                          checked={compactMode}
                          onChange={(e) => setCompactMode(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="relative w-11 h-6 bg-[#2a2724] border border-[#524c44] rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-[#e5cfaa]/50 peer-checked:bg-[#e5cfaa] peer-checked:border-[#e5cfaa] transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-[18px] after:w-[18px] after:rounded-full after:bg-[#f4f0e9] peer-checked:after:bg-[#1a1611] peer-checked:after:translate-x-5 after:transition-transform"></div>
                      </label>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* Danger Zone Tab */}
            {!managedIdentity && activeTab === "danger" && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                <div className={cn(componentStyles.card.base, "border-red-500/20", "p-6")}>
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-lg bg-red-500/20 flex items-center justify-center">
                      <Trash2 className="w-5 h-5 text-red-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-white">Danger Zone</h2>
                      <p className="text-sm text-zinc-500">Irreversible destructive actions</p>
                    </div>
                  </div>
                  <p className="text-sm text-zinc-400 mb-6">
                    Delete your projects before deleting your account. Account deletion is permanent.
                  </p>
                  <label className="block mb-4 text-sm text-zinc-300">
                    Current password
                    <input type="password" autoComplete="current-password" value={deletionPassword}
                      onChange={(event) => setDeletionPassword(event.target.value)}
                      className={cn(componentStyles.input.base, "mt-2 max-w-sm")} />
                  </label>
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    disabled={!deletionPassword}
                    onClick={handleDeleteAccount}
                    className={cn("flex items-center gap-2", componentStyles.button.danger)}
                  >
                    <Trash2 className="w-4 h-4" />
                    Delete My Account
                  </motion.button>
                </div>
              </motion.div>
            )}
      </div>
    </DashboardLayout>
  );
}
