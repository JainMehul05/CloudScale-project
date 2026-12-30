import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";

export interface EmailVerificationToken {
  token: string;
  expires: Date;
  email: string;
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() || process.env.VERIFICATION_MAIL_ENDPOINT?.trim());
}

export function getMailProviderName(): "resend" | "http-endpoint" | "unconfigured" {
  if (process.env.RESEND_API_KEY?.trim()) return "resend";
  if (process.env.VERIFICATION_MAIL_ENDPOINT?.trim()) return "http-endpoint";
  return "unconfigured";
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderEmailHtml({ heading, bodyLines, highlight, footer }: { heading: string; bodyLines: string[]; highlight?: string; footer: string }): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#111110;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#f4f0e9;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#191917;border:1px solid #3c3731;border-radius:10px;padding:32px;">
      <tr><td>
        <p style="margin:0 0 20px;font-size:13px;letter-spacing:0.14em;text-transform:uppercase;color:#e5cfaa;">CloudScale</p>
        <h1 style="margin:0 0 12px;font-size:22px;font-weight:600;color:#f4f0e9;">${escapeHtml(heading)}</h1>
        ${bodyLines.map((line) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#c9c3b8;">${escapeHtml(line)}</p>`).join("")}
        ${highlight ? `<div style="margin:24px 0;padding:16px;text-align:center;background:#121210;border:1px solid #594f40;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:600;letter-spacing:0.32em;color:#e5cfaa;">${escapeHtml(highlight)}</div>` : ""}
        <p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#9c958a;border-top:1px solid #2e2a26;padding-top:16px;">${escapeHtml(footer)}</p>
      </td></tr>
    </table>
  </body>
</html>`;
}

async function sendMail({ to, subject, text, html }: { to: string; subject: string; text: string; html: string }): Promise<void> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const endpoint = process.env.VERIFICATION_MAIL_ENDPOINT?.trim();

  if (resendKey) {
    const from = process.env.RESEND_FROM_EMAIL?.trim() || process.env.VERIFICATION_MAIL_FROM?.trim() || "CloudScale <onboarding@resend.dev>";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`,
      },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
      body: JSON.stringify({ from, to: [to], subject, text, html }),
    });
    if (!response.ok) {
      throw new Error("Email delivery failed");
    }
    return;
  }

  if (!endpoint) {
    throw new Error("Email delivery is not configured");
  }

  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    throw new Error("Email delivery endpoint is invalid");
  }
  const hostname = parsedEndpoint.hostname.toLowerCase();
  const isLocal = ["localhost", "127.0.0.1", "[::1]", "mail"].includes(hostname);
  const isLinkLocal = hostname.startsWith("169.254.") || hostname === "metadata.google.internal";
  if (isLinkLocal || (parsedEndpoint.protocol !== "https:" && !(parsedEndpoint.protocol === "http:" && isLocal))) {
    throw new Error("Email delivery endpoint must use HTTPS or an explicit local relay");
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.VERIFICATION_MAIL_API_KEY) {
    headers.Authorization = `Bearer ${process.env.VERIFICATION_MAIL_API_KEY}`;
  }
  const response = await fetch(parsedEndpoint.toString(), {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(10000),
    redirect: "error",
    body: JSON.stringify({
      from: process.env.VERIFICATION_MAIL_FROM || "CloudScale <noreply@cloudscale.local>",
      to: [to],
      subject,
      text,
      html,
    }),
  });
  if (!response.ok) throw new Error("Email delivery failed");
}

export async function generateVerificationToken(email: string): Promise<EmailVerificationToken> {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

  await prisma.verificationToken.create({
    data: {
      identifier: email.toLowerCase(),
      token: hashVerificationToken(token),
      expires,
    },
  });

  return { token, expires, email: email.toLowerCase() };
}

export function hashVerificationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function consumeVerificationToken(token: string): Promise<EmailVerificationToken | null> {
  const stored = await prisma.verificationToken.findUnique({
    where: { token: hashVerificationToken(token) },
  });

  if (!stored) {
    return null;
  }

  if (stored.expires < new Date()) {
    await prisma.verificationToken.delete({ where: { token: hashVerificationToken(token) } });
    return null;
  }

  await prisma.verificationToken.delete({ where: { token: hashVerificationToken(token) } });
  return { token: stored.token, expires: stored.expires, email: stored.identifier };
}

export async function sendVerificationEmail(email: string, token: string): Promise<void> {
  const url = new URL("/auth/verify-email", process.env.CLOUDSCALE_PUBLIC_URL || process.env.NEXTAUTH_URL || "http://localhost:3000");
  url.searchParams.set("token", token);
  await sendMail({
    to: email,
    subject: "Verify your CloudScale account",
    text: `Verify your email: ${url}`,
    html: renderEmailHtml({
      heading: "Verify your email address",
      bodyLines: [
        "Confirm your email address to activate your CloudScale account.",
        `Verification link (expires in 24 hours): ${url.toString()}`,
      ],
      footer: "If you did not create a CloudScale account, you can safely ignore this email.",
    }),
  });
}

export async function sendOtpEmail(
  email: string,
  code: string,
  purpose: "SIGNUP" | "LOGIN",
  expiresMinutes = 5
): Promise<void> {
  const label = purpose === "SIGNUP" ? "create your CloudScale account" : "sign in to CloudScale";
  await sendMail({
    to: email,
    subject: `${code} is your CloudScale verification code`,
    text: `Use this 6-digit code to ${label}: ${code}\n\nThis code expires in ${expiresMinutes} minutes and can only be used once. If you did not request it, ignore this email.`,
    html: renderEmailHtml({
      heading: purpose === "SIGNUP" ? "Finish creating your account" : "Your sign-in verification code",
      bodyLines: [
        `Enter this 6-digit code to ${label}:`,
        `It expires in ${expiresMinutes} minutes and can only be used once.`,
      ],
      highlight: code,
      footer: "Never share this code with anyone. If you did not request it, you can safely ignore this email.",
    }),
  });
}

export async function sendPasswordResetEmail(email: string, token: string): Promise<void> {
  const url = new URL("/auth/reset-password", process.env.CLOUDSCALE_PUBLIC_URL || process.env.NEXTAUTH_URL || "http://localhost:3000");
  url.searchParams.set("token", token);
  await sendMail({
    to: email,
    subject: "Reset your CloudScale password",
    text: `Reset your CloudScale password using this link (valid for 30 minutes, single use): ${url}`,
    html: renderEmailHtml({
      heading: "Reset your password",
      bodyLines: [
        "A password reset was requested for your CloudScale account.",
        `Open this single-use link within 30 minutes to choose a new password: ${url.toString()}`,
      ],
      footer: "If you did not request a password reset, you can safely ignore this email. Your existing password remains unchanged.",
    }),
  });
}

export async function sendExistingAccountNotice(email: string, context: "signup" | "verify"): Promise<void> {
  const base = process.env.CLOUDSCALE_PUBLIC_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
  const signInUrl = new URL("/auth/signin", base).toString();
  const body =
    context === "verify"
      ? `Someone tried to start email-code signup for this address, which already has a pending CloudScale account. Verify your email or reset your password at ${signInUrl}.`
      : `Someone tried to create a CloudScale account using this email, which is already registered. Sign in at ${signInUrl}.`;
  await sendMail({
    to: email,
    subject: "Sign in to your CloudScale account",
    text: body,
    html: renderEmailHtml({
      heading: "You already have a CloudScale account",
      bodyLines: [body],
      footer: "If this wasn't you, no changes were made to your account.",
    }),
  });
}
