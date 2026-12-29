// Dry-run inventory by default. The only write mode supports approved synthetic fixtures.
const FIXTURE_EMAIL = /^cloudscale-fixture-[a-z0-9-]+\+clerk_test@example\.com$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const BCRYPT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const MIGRATION_MARKER = 'synthetic-fixture-v1';

class MigrationError extends Error {}

function deny(message) { throw new MigrationError(message); }

function requireSyntheticApproval(env, userId) {
  if (env.CLOUDSCALE_CLERK_SYNTHETIC_IMPORT !== 'approved' || !UUID.test(userId || '')) {
    deny('Synthetic import requires explicit approval and a single fixture UUID.');
  }
  if (!env.CLERK_SECRET_KEY?.startsWith('sk_test_')) deny('A Clerk test-instance secret key is required.');
  let database;
  try { database = new URL(env.DATABASE_URL); } catch { deny('A dedicated local fixture database is required.'); }
  if (!['postgresql:', 'postgres:'].includes(database.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
      !/^\/cloudscale_clerk_fixture_[a-z0-9_]+$/.test(database.pathname)) {
    deny('Import is restricted to a dedicated local cloudscale_clerk_fixture_ database.');
  }
}

async function inventory(prisma) {
  const [total, mapped, disabled, passwordBacked, verified, eligible] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { clerkUserId: { not: null } } }),
    prisma.user.count({ where: { identityDisabledAt: { not: null } } }),
    prisma.user.count({ where: { password: { not: null } } }),
    prisma.user.count({ where: { emailVerified: { not: null } } }),
    prisma.user.count({ where: { clerkUserId: null, identityDisabledAt: null, password: { not: null }, emailVerified: { not: null }, lockedUntil: null } }),
  ]);
  return { total, mapped, disabled, passwordBacked, verified, eligibleForReview: eligible };
}

function approvedRemote(user, row) {
  const primary = user?.emailAddresses?.find(email => email.id === user.primaryEmailAddressId);
  if (!user || user.externalId !== row.id || user.privateMetadata?.cloudscaleMigration !== MIGRATION_MARKER ||
      !/^user_[A-Za-z0-9]+$/.test(user.id) || user.banned || user.locked ||
      !primary || primary.emailAddress !== row.email || primary.verification?.status !== 'verified' ||
      (row.clerkUserId && row.clerkUserId !== user.id)) {
    deny('External identity conflicts with the approved fixture. No mapping was written.');
  }
}

async function importSynthetic(prisma, clerk, env, userId) {
  requireSyntheticApproval(env, userId);
  const row = await prisma.user.findUnique({
    where: { id: userId }, select: {
      id: true, email: true, password: true, emailVerified: true, clerkUserId: true,
      identityDisabledAt: true, lockedUntil: true,
    },
  });
  if (!row || !FIXTURE_EMAIL.test(row.email) || !row.emailVerified || !BCRYPT.test(row.password || '') ||
      row.identityDisabledAt || row.lockedUntil) {
    deny('Only a verified, unlocked, synthetic bcrypt credential fixture can be imported.');
  }
  const external = await clerk.users.getUserList({ externalId: [row.id], limit: 2 });
  if (external.totalCount > 1) deny('Duplicate external identities detected.');
  let remote = external.data[0];
  if (remote) {
    approvedRemote(remote, row);
  } else {
    if (row.clerkUserId) deny('Local mapping exists but the matching external identity is absent.');
    const matches = await clerk.users.getUserList({ emailAddress: [row.email], limit: 2 });
    if (matches.data.some(user => user.emailAddresses?.some(email => email.emailAddress === row.email)) ||
        matches.totalCount > matches.data.length) deny('Email conflict requires independent identity review.');
    // An interrupted create is repeatable because the exact externalId and private marker identify the fixture.
    remote = await clerk.users.createUser({
      externalId: row.id, emailAddress: [row.email], passwordDigest: row.password, passwordHasher: 'bcrypt',
      privateMetadata: { cloudscaleMigration: MIGRATION_MARKER },
    });
    approvedRemote(remote, row);
  }
  if (row.clerkUserId) return { status: 'already-mapped' };
  const result = await prisma.$transaction(async tx => {
    const tombstone = await tx.clerkIdentityState.findUnique({ where: { clerkUserId: remote.id } });
    if (tombstone?.deletedAt || tombstone?.providerDisabledAt || tombstone?.profileConflictAt) {
      deny('External identity is disabled or conflicted.');
    }
    return tx.user.updateMany({
      where: { id: row.id, email: row.email, password: row.password, emailVerified: row.emailVerified,
        clerkUserId: null, identityDisabledAt: null, lockedUntil: null },
      data: { clerkUserId: remote.id },
    });
  });
  if (!result.count) deny('Local fixture changed concurrently. Retry after review.');
  return { status: 'mapped' };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--import-synthetic')) {
    deny('Usage: node scripts/clerk-migration.cjs [--import-synthetic fixture-uuid]');
  }
  if (args.length) requireSyntheticApproval(process.env, args[1]);
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  try {
    if (!args.length) return console.log(JSON.stringify(await inventory(prisma)));
    const { createClerkClient } = require('@clerk/backend');
    const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
    console.log(JSON.stringify(await importSynthetic(prisma, clerk, process.env, args[1])));
  } finally { await prisma.$disconnect(); }
}

if (require.main === module) main().catch(error => {
  // Provider/Prisma errors can contain emails, digests, credentials or request bodies.
  console.error(error instanceof MigrationError ? error.message : 'Migration operation failed. Review configuration securely.');
  process.exitCode = 1;
});

module.exports = { inventory, importSynthetic, requireSyntheticApproval };
