import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { checkRateLimit, getClientIp } from "@/lib/ratelimit";
import { createAuditLog, AuditAction } from "@/lib/audit";

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: PrismaAdapter(prisma),
  providers: [
    Credentials({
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
          key: `login:email:${email.toLowerCase()}`,
          limit: 5,
          windowMs: 15 * 60 * 1000,
        });

        if (!ipRateLimit.success || !emailRateLimit.success) {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { email: email.toLowerCase() },
        });

        if (!user || !user.password) {
          return null;
        }

        // Check email verification
        if (!user.emailVerified) {
          await createAuditLog({
            userId: user.id,
            action: AuditAction.LOGIN_FAILED,
            metadata: { reason: "Email not verified" },
            ipAddress: ip,
          });
          return null;
        }

        // Check account lockout
        if (user.lockedUntil && user.lockedUntil > new Date()) {
          await createAuditLog({
            userId: user.id,
            action: AuditAction.ACCOUNT_LOCKED,
            metadata: { reason: "Account locked", lockedUntil: user.lockedUntil },
            ipAddress: ip,
          });
          return null;
        }

        const isValid = await bcrypt.compare(
          credentials.password as string,
          user.password
        );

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

        // Successful login - reset failed attempts and lock
        const reset = await prisma.user.updateMany({
          where: { id: user.id, sessionVersion: user.sessionVersion, OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });

        if (!reset.count) return null;
        await createAuditLog({
          userId: user.id,
          action: AuditAction.LOGIN_SUCCESS,
          metadata: {},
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
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.sessionVersion = (user as { sessionVersion?: number }).sessionVersion;
      }
      if (typeof token.id !== "string" || typeof token.sessionVersion !== "number") return null;
      const current = await prisma.user.findUnique({ where: { id: token.id }, select: { name: true, sessionVersion: true } });
      if (!current || current.sessionVersion !== token.sessionVersion) return null;
      token.name = current.name;
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string }).id = token.id as string;
      }
      return session;
    },
  },
  events: {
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
    maxAge: 30 * 24 * 60 * 60, // 30 days
    updateAge: 24 * 60 * 60, // 24 hours - refresh session if older than this
  },
  cookies: {
    sessionToken: {
      name: "cloudscale.session-token",
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 60 * 60, // 30 days
      },
    },
    callbackUrl: {
      name: "cloudscale.callback-url",
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 24 * 60 * 60, // 24 hours
      },
    },
    csrfToken: {
      name: "cloudscale.csrf-token",
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 24 * 60 * 60, // 24 hours
      },
    },
  },
  jwt: {
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  trustHost: true,
  secret: process.env.NEXTAUTH_SECRET,
});