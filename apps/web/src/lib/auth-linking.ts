import { prisma } from "@/lib/prisma";
import { AuditAction, createAuditLog } from "@/lib/audit";
import { Prisma } from "@prisma/client";

export type OAuthProviderName = "github" | "google";

export interface VerifiedOAuthIdentity {
  provider: OAuthProviderName;
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name?: string | null;
  image?: string | null;
  scope?: string | null;
  tokenType?: string | null;
}

export async function fetchGitHubPrimaryVerifiedEmail(accessToken: string | undefined): Promise<{ email: string; verified: boolean } | null> {
  if (!accessToken) return null;
  try {
    const response = await fetch("https://api.github.com/user/emails", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "CloudScale",
      },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const emails = (await response.json()) as Array<{ email?: string; primary?: boolean; verified?: boolean }>;
    if (!Array.isArray(emails)) return null;
    const primary = emails.find((entry) => entry.primary === true && entry.verified === true && typeof entry.email === "string");
    if (!primary?.email) return null;
    return { email: primary.email.trim().toLowerCase(), verified: true };
  } catch {
    return null;
  }
}

export type OAuthSignInDecision =
  | { allowed: true; linkedExistingUserId?: string }
  | { allowed: false; redirect: string };

/**
 * Safe OAuth account linking:
 * 1. Provider MUST assert a verified email.
 * 2. If (provider, providerAccountId) is already linked -> allow (unless account locked).
 * 3. If a User with normalized email exists:
 *    - ONLY link if existing User.emailVerified is non-null (prevents pre-hijack takeover).
 *    - Never link onto a locked account.
 *    - Strip raw access/refresh/id tokens since CloudScale only needs login identity here.
 * 4. Otherwise allow adapter to create a brand-new verified User + Account.
 */
export async function resolveOAuthSignIn(identity: VerifiedOAuthIdentity): Promise<OAuthSignInDecision> {
  const email = identity.email.trim().toLowerCase();
  if (!email || !identity.emailVerified) {
    return { allowed: false, redirect: "/auth/error?error=EmailNotVerified" };
  }

  const now = new Date();
  const existingAccount = await prisma.account.findUnique({
    where: {
      provider_providerAccountId: {
        provider: identity.provider,
        providerAccountId: identity.providerAccountId,
      },
    },
    include: {
      user: { select: { id: true, emailVerified: true, lockedUntil: true } },
    },
  });

  if (existingAccount) {
    if (existingAccount.user.lockedUntil && existingAccount.user.lockedUntil > now) {
      return { allowed: false, redirect: "/auth/error?error=AccountLocked" };
    }
    if (!existingAccount.user.emailVerified) {
      await prisma.user.update({
        where: { id: existingAccount.user.id },
        data: { emailVerified: now },
      });
    }
    await createAuditLog({
      userId: existingAccount.user.id,
      action: AuditAction.LOGIN_SUCCESS,
      metadata: { method: identity.provider },
    });
    return { allowed: true };
  }

  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerified: true, lockedUntil: true },
  });

  if (existingUser) {
    if (existingUser.lockedUntil && existingUser.lockedUntil > now) {
      return { allowed: false, redirect: "/auth/error?error=AccountLocked" };
    }
    if (!existingUser.emailVerified) {
      return { allowed: false, redirect: "/auth/error?error=AccountNotLinked" };
    }
    try {
      await prisma.account.create({
        data: {
          userId: existingUser.id,
          type: "oauth",
          provider: identity.provider,
          providerAccountId: identity.providerAccountId,
          scope: identity.scope ?? null,
          token_type: identity.tokenType ?? null,
          // Do not persist raw provider access/refresh/id tokens for login-only OAuth.
        },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
        throw error;
      }
      const linked = await prisma.account.findUnique({
        where: { provider_providerAccountId: { provider: identity.provider, providerAccountId: identity.providerAccountId } },
        include: { user: { select: { id: true, lockedUntil: true } } },
      });
      if (linked?.user.id !== existingUser.id) {
        return { allowed: false, redirect: "/auth/error?error=AccountNotLinked" };
      }
      if (linked.user.lockedUntil && linked.user.lockedUntil > new Date()) {
        return { allowed: false, redirect: "/auth/error?error=AccountLocked" };
      }
    }
    await createAuditLog({
      userId: existingUser.id,
      action: AuditAction.OAUTH_ACCOUNT_LINKED,
      metadata: { provider: identity.provider },
    });
    await createAuditLog({
      userId: existingUser.id,
      action: AuditAction.LOGIN_SUCCESS,
      metadata: { method: identity.provider, linked: true },
    });
    return { allowed: true, linkedExistingUserId: existingUser.id };
  }

  return { allowed: true };
}
