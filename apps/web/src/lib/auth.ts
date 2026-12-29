import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { Adapter } from "next-auth/adapters";
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/ratelimit";
import { createAuditLog, AuditAction } from "@/lib/audit";
import { consumeOtpChallenge, type OtpPurpose } from "@/lib/auth-otp";
import { getGitHubOAuthCredentials, getGoogleOAuthCredentials } from "@/lib/auth-config";
import { fetchGitHubPrimaryVerifiedEmail, resolveOAuthSignIn } from "@/lib/auth-linking";

function buildSafeAdapter(): Adapter {
  const base = PrismaAdapter(prisma);
  return {
    ...base,
    async getUserByEmail(email) {
      return base.getUserByEmail!(email.trim().toLowerCase());
    },
    async createUser(data) {
      const normalized = {
        ...data,
        email: data.email.trim().toLowerCase(),
        emailVerified: data.emailVerified ?? new Date(),
      };
      return base.createUser!(normalized);
    },
    async linkAccount(account) {
      // Do not persist raw provider access/refresh/id tokens for login-only OAuth identities.
      await base.linkAccount!({
        userId: account.userId,
        type: account.type,
        provider: account.provider,
        providerAccountId: account.providerAccountId,
        scope: account.scope,
        token_type: account.token_type,
      });
    },
  };
}

const githubCreds = getGitHubOAuthCredentials();
const googleCreds = getGoogleOAuthCredentials();

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: buildSafeAdapter(),
  providers: [
    ...(githubCreds
      ? [
          GitHub({
            clientId: githubCreds.clientId,
            clientSecret: githubCreds.clientSecret,
            allowDangerousEmailAccountLinking: false,
            authorization: { params: { scope: "read:user user:email" } },
          }),
        ]
      : []),
    ...(googleCreds
      ? [
          Google({
            clientId: googleCreds.clientId,
            clientSecret: googleCreds.clientSecret,
            allowDangerousEmailAccountLinking: false,
          }),
        ]
      : []),
    Credentials({
      id: "credentials",
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (credentials, req) => {
        if (typeof credentials?.email !== "string" || typeof credentials?.password !== "string") {
          return null;
        }

        const email = credentials.email.trim().toLowerCase();
        const ip = getClientIp(req);

        const ipRateLimit = await checkRateLimit({
          key: `login:ip:${ip}`,
          limit: 10,
          windowMs: 15 * 60 * 1000,
        });
        const emailRateLimit = await checkRateLimit({
          key: `login:email:${email}`,
          limit: 5,
          windowMs: 15 * 60 * 1000,
        });

        if (!ipRateLimit.success || !emailRateLimit.success) {
          return null;
        }

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user || !user.password || user.identityDisabledAt) {
          return null;
        }

        if (!user.emailVerified) {
          await createAuditLog({
            userId: user.id,
            action: AuditAction.LOGIN_FAILED,
            metadata: { reason: "Email not verified" },
            ipAddress: ip,
          });
          return null;
        }

        if (user.lockedUntil && user.lockedUntil > new Date()) {
          await createAuditLog({
            userId: user.id,
            action: AuditAction.ACCOUNT_LOCKED,
            metadata: { reason: "Account locked", lockedUntil: user.lockedUntil },
            ipAddress: ip,
          });
          return null;
        }

        const isValid = await bcrypt.compare(credentials.password, user.password);
        if (!isValid) {
          const now = new Date();
          const lockDuration = 15 * 60 * 1000;
          const failedAttempts = await prisma.$transaction(async (tx) => {
            await tx.user.updateMany({
              where: { id: user.id, lockedUntil: { lte: now } },
              data: { failedLoginAttempts: 0, lockedUntil: null },
            });
            const result = await tx.user.updateMany({
              where: { id: user.id, password: user.password, lockedUntil: null },
              data: { failedLoginAttempts: { increment: 1 } },
            });
            if (!result.count) return 0;
            const current = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { failedLoginAttempts: true } });
            if (current.failedLoginAttempts >= 5) {
              await tx.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(now.getTime() + lockDuration) } });
              await tx.auditLog.create({ data: { userId: user.id, action: AuditAction.ACCOUNT_LOCKED, ipAddress: ip } });
            }
            return current.failedLoginAttempts;
          });
          await createAuditLog({
            userId: user.id,
            action: AuditAction.LOGIN_FAILED,
            metadata: { failedAttempts, reason: "Invalid password" },
            ipAddress: ip,
          });
          return null;
        }

        const reset = await prisma.user.updateMany({
          where: { id: user.id, sessionVersion: user.sessionVersion, OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] },
          data: { failedLoginAttempts: 0, lockedUntil: null },
        });
        if (!reset.count) return null;

        await createAuditLog({
          userId: user.id,
          action: AuditAction.LOGIN_SUCCESS,
          metadata: { method: "password" },
          ipAddress: ip,
        });

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
    Credentials({
      id: "email-otp",
      name: "Email OTP",
      credentials: {
        email: { label: "Email", type: "email" },
        code: { label: "Code", type: "text" },
        purpose: { label: "Purpose", type: "text" },
      },
      authorize: async (credentials, req) => {
        const email = typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
        const code = typeof credentials?.code === "string" ? credentials.code.trim() : "";
        const purposeRaw = typeof credentials?.purpose === "string" ? credentials.purpose.trim().toUpperCase() : "";
        if (!email || !/^\d{6}$/.test(code) || (purposeRaw !== "SIGNUP" && purposeRaw !== "LOGIN")) {
          return null;
        }

        const purpose = purposeRaw as OtpPurpose;
        const ip = getClientIp(req);
        const ipLimit = await checkRateLimit({ key: `otp:verify:ip:${ip}`, limit: 15, windowMs: 15 * 60 * 1000 });
        const emailLimit = await checkRateLimit({ key: `otp:verify:email:${email}`, limit: 10, windowMs: 15 * 60 * 1000 });
        if (!ipLimit.success || !emailLimit.success) {
          return null;
        }

        const verification = await consumeOtpChallenge({ email, purpose, code });
        if (!verification.ok) {
          await createAuditLog({
            action: AuditAction.OTP_FAILED,
            metadata: { purpose, reason: verification.reason },
            ipAddress: ip,
          });
          return null;
        }

        const now = new Date();
        if (purpose === "SIGNUP") {
          try {
            const created = await prisma.user.create({
              data: {
                email,
                name: verification.name || null,
                emailVerified: now,
                password: null,
              },
            });
            await createAuditLog({
              userId: created.id,
              action: AuditAction.REGISTER_SUCCESS,
              metadata: { method: "email-otp" },
              ipAddress: ip,
            });
            await createAuditLog({
              userId: created.id,
              action: AuditAction.OTP_VERIFIED,
              metadata: { purpose, challengeId: verification.challengeId },
              ipAddress: ip,
            });
            return {
              id: created.id,
              email: created.email,
              name: created.name,
              image: created.image,
              sessionVersion: created.sessionVersion,
            };
          } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
              // Concurrent account creation won the race; refuse silent takeover.
              return null;
            }
            throw error;
          }
        }

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user || !user.emailVerified || (user.lockedUntil && user.lockedUntil > now)) {
          return null;
        }
        const reset = await prisma.user.updateMany({
          where: { id: user.id, sessionVersion: user.sessionVersion, emailVerified: { not: null }, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });
        if (!reset.count) return null;
        await createAuditLog({
          userId: user.id,
          action: AuditAction.OTP_VERIFIED,
          metadata: { purpose, challengeId: verification.challengeId },
          ipAddress: ip,
        });
        await createAuditLog({
          userId: user.id,
          action: AuditAction.LOGIN_SUCCESS,
          metadata: { method: "email-otp" },
          ipAddress: ip,
        });

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!account || (account.type !== "oauth" && account.type !== "oidc")) return true;
      if (account.provider !== "github" && account.provider !== "google") return false;

      let verifiedEmail: string | null = null;
      let emailVerified = false;

      if (account.provider === "google") {
        const gProfile = profile as { email?: string; email_verified?: boolean } | undefined;
        if (gProfile?.email_verified === true && typeof gProfile.email === "string") {
          verifiedEmail = gProfile.email.trim().toLowerCase();
          emailVerified = true;
        }
      } else if (account.provider === "github") {
        const primary = await fetchGitHubPrimaryVerifiedEmail(account.access_token);
        if (primary?.verified) {
          verifiedEmail = primary.email;
          emailVerified = true;
        }
      }

      if (!verifiedEmail || !emailVerified) {
        return "/auth/error?error=EmailNotVerified";
      }

      user.email = verifiedEmail;
      const decision = await resolveOAuthSignIn({
        provider: account.provider,
        providerAccountId: account.providerAccountId,
        email: verifiedEmail,
        emailVerified,
        name: user.name,
        image: user.image,
        scope: account.scope,
        tokenType: account.token_type,
      });

      if (!decision.allowed) return decision.redirect;
      return true;
    },
    async jwt({ token, user }) {
      if (user?.id) {
        token.id = user.id;
        const explicitVersion = (user as { sessionVersion?: number }).sessionVersion;
        if (typeof explicitVersion === "number") {
          token.sessionVersion = explicitVersion;
        } else {
          const fresh = await prisma.user.findUnique({
            where: { id: user.id },
            select: { name: true, sessionVersion: true },
          });
          if (!fresh) return null;
          token.sessionVersion = fresh.sessionVersion;
          token.name = fresh.name;
          return token;
        }
      }
      if (typeof token.id !== "string" || typeof token.sessionVersion !== "number") return null;
      const current = await prisma.user.findUnique({
        where: { id: token.id },
        select: { name: true, sessionVersion: true, identityDisabledAt: true },
      });
      if (!current || current.identityDisabledAt || current.sessionVersion !== token.sessionVersion) return null;
      token.name = current.name;
      return token;
    },
    async session({ session, token }) {
      if (session.user && typeof token.id === "string") {
        (session.user as { id?: string }).id = token.id;
      }
      return session;
    },
  },
  events: {
    async createUser({ user }) {
      if (user.id) {
        await createAuditLog({
          userId: user.id,
          action: AuditAction.REGISTER_SUCCESS,
          metadata: { method: "oauth" },
        });
      }
    },
    async signOut(message) {
      const token = "token" in message ? message.token : null;
      if (token?.id) {
        await createAuditLog({
          userId: token.id as string,
          action: AuditAction.LOGOUT,
          metadata: {},
        });
      }
    },
  },
  pages: {
    signIn: "/auth/signin",
    error: "/auth/error",
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60,
    updateAge: 24 * 60 * 60,
  },
  cookies: {
    sessionToken: {
      name: "cloudscale.session-token",
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 60 * 60,
      },
    },
    callbackUrl: {
      name: "cloudscale.callback-url",
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 24 * 60 * 60,
      },
    },
    csrfToken: {
      name: "cloudscale.csrf-token",
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 24 * 60 * 60,
      },
    },
  },
  jwt: {
    maxAge: 30 * 24 * 60 * 60,
  },
  trustHost: true,
  secret: process.env.NEXTAUTH_SECRET,
});
