import { decrypt, deserializeEncrypted } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";
import { redactText } from "@/lib/telemetry";

export class EvidenceScopeError extends Error {
  constructor() { super("Deployment unavailable."); }
}

export type Redactor = (input: string) => string;
const mask = "[redacted]";

export function redact(input: string, knownValues: string[] = []): string {
  const protectedValues = [
    ...knownValues, process.env.DATABASE_URL, process.env.REDIS_URL, process.env.REDIS_PASSWORD, process.env.CLOUDSCALE_DB_PASSWORD,
    process.env.CLOUDSCALE_ACTION_SIGNING_SECRET, process.env.NEXTAUTH_SECRET, process.env.AUTH_SECRET, process.env.AUTH_OTP_SECRET,
    process.env.CLERK_SECRET_KEY, process.env.CLERK_WEBHOOK_SIGNING_SECRET,
    process.env.ENV_ENCRYPTION_KEY, process.env.GITHUB_APP_PRIVATE_KEY,
    process.env.GITHUB_WEBHOOK_SECRET, process.env.CLOUDSCALE_METRICS_TOKEN,
    process.env.GITHUB_OAUTH_CLIENT_SECRET, process.env.AUTH_GITHUB_SECRET,
    process.env.GOOGLE_CLIENT_SECRET, process.env.AUTH_GOOGLE_SECRET,
    process.env.VERIFICATION_MAIL_API_KEY, process.env.RESEND_API_KEY,
  ].filter((v): v is string => Boolean(v));
  // Mask known values before truncating. Otherwise a cut through a secret can leak its prefix.
  if (input.length > 65536) return "[oversized record omitted]";
  let value = input;
  for (const secret of protectedValues.sort((a, b) => b.length - a.length)) {
    value = value.replaceAll(secret, mask);
  }
  return redactText(value)
    .replace(/([?&][\w.%~-]+=)[^&#\s]*/g, "$1[redacted]")
    .replace(/\b(?:sk-[\w-]{8,}|xox[baprs]-[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g, mask)
    .replace(/(^|\s|["'])([A-Z_][A-Z0-9_]{1,})=(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/g, "$1$2=[redacted]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

export async function getScopeRedactor(userId: string, deploymentId: string): Promise<Redactor> {
  const scope = await prisma.deployment.findFirst({
    where: { id: deploymentId, project: { userId } },
    select: { projectId: true },
  });
  if (!scope) throw new EvidenceScopeError();
  // Include every environment of this owned project. Logs or a question may mention a
  // copied production value even when the selected deployment is a preview.
  const entries = await prisma.environmentVariable.findMany({
    where: { projectId: scope.projectId, project: { userId } },
    select: { valueEncrypted: true }, take: 257,
  });
  if (entries.length > 256) throw new Error("Project redaction budget exceeded.");
  const values: string[] = [];
  for (const entry of entries) {
    // Fail closed on malformed or unreadable ciphertext.
    values.push(await decrypt(deserializeEncrypted(entry.valueEncrypted)));
  }
  return (input) => redact(input, values);
}
