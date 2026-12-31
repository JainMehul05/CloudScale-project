import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readCandidates, type Candidate, type Evidence } from "./evidence";
import { embedTexts, embeddingNamespace, ProviderError } from "./provider";
import { EvidenceScopeError, getScopeRedactor, type Redactor } from "./redact";

export type { Evidence } from "./evidence";

type Chunk = { item: Candidate; input: string; hash: string };
type Match = { sourceKey: string; similarity: number };

function chunk(item: Candidate): Chunk {
  const input = [item.title, item.text].join("\n").normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 1500);
  return { item, input, hash: createHash("sha256").update(input).digest("hex") };
}

// Source keys are derived exclusively from the authorized database window and built-in guides.
// Check their current parent records again when reading the cache and computing distances.
function allowed(chunks: Chunk[], userId: string, model: string, dimensions: number) {
  const keys = chunks.map(({ item, hash }) =>
    Prisma.sql`(${item.sourceKey}, ${hash}, ${item.deploymentId}::text, ${item.logId}::text)`);
  return Prisma.sql`
    FROM "CopilotEmbedding" e
    JOIN (VALUES ${Prisma.join(keys)}) AS source(key, hash, deployment, log)
      ON e."sourceKey" = source.key AND e."contentHash" = source.hash
      AND e."deploymentId" IS NOT DISTINCT FROM source.deployment
      AND e."logId" IS NOT DISTINCT FROM source.log
    LEFT JOIN "Deployment" d ON d.id = e."deploymentId"
    LEFT JOIN "Project" p ON p.id = d."projectId"
    WHERE (e."deploymentId" IS NULL OR p."userId" = ${userId})
      AND e.model = ${model} AND e.dimensions = ${dimensions}
      AND e."indexedAt" >= now() - interval '30 days'`;
}

async function resolveVectorType(): Promise<{ type: Prisma.Sql; distanceOp: Prisma.Sql }> {
  const rows = await prisma.$queryRaw<{ schema: string }[]>`
    SELECT n.nspname AS schema
    FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'vector'
    LIMIT 1`;
  const schema = rows[0]?.schema;
  if (!schema || !/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) {
    throw new ProviderError("unavailable");
  }
  return {
    type: Prisma.raw(`"${schema}".vector`),
    distanceOp: Prisma.raw(`OPERATOR("${schema}".<=>)`),
  };
}

async function indexAndSearch(
  userId: string, chunks: Chunk[], question: string, signal?: AbortSignal,
): Promise<Match[]> {
  const vectorSpec = await resolveVectorType();
  const model = await embeddingNamespace(signal);
  const [query] = await embedTexts([question], signal);
  const scope = allowed(chunks, userId, model, query.length);
  const cached = await prisma.$queryRaw<{ sourceKey: string }[]>`SELECT e."sourceKey" ${scope}`;
  const indexed = new Set(cached.map(row => row.sourceKey));
  const missing = chunks.filter(c => !indexed.has(c.item.sourceKey));
  const rows: Prisma.Sql[] = [];
  for (let i = 0; i < missing.length; i += 8) {
    const batch = missing.slice(i, i + 8);
    const vectors = await embedTexts(batch.map(c => c.input), signal);
    for (const [j, { item, hash }] of batch.entries()) {
      const vector = vectors[j];
      if (vector.length !== query.length) throw new ProviderError("invalid_response");
      rows.push(Prisma.sql`(${item.sourceKey}, ${item.deploymentId}::text, ${item.logId}::text, ${hash},
        ${model}, ${query.length}::integer, ${JSON.stringify(vector)}::${vectorSpec.type})`);
    }
  }
  // Never commit partially computed batches or mix embeddings across a model replacement.
  if (await embeddingNamespace(signal) !== model) throw new ProviderError("unavailable");
  signal?.throwIfAborted();
  if (rows.length) {
    await prisma.$executeRaw`
      INSERT INTO "CopilotEmbedding" ("sourceKey", "deploymentId", "logId", "contentHash", model, dimensions, embedding)
      SELECT src.* FROM (VALUES ${Prisma.join(rows)}) AS src(key, dep, log, hash, model, dims, vector)
      WHERE src.dep IS NULL OR EXISTS (
        SELECT 1 FROM "Deployment" d JOIN "Project" p ON p.id = d."projectId"
        WHERE d.id = src.dep AND p."userId" = ${userId}
      )
      ON CONFLICT ("sourceKey") DO UPDATE SET "contentHash" = excluded."contentHash",
        model = excluded.model, dimensions = excluded.dimensions, embedding = excluded.embedding, "indexedAt" = now()
      WHERE "CopilotEmbedding"."deploymentId" IS NOT DISTINCT FROM excluded."deploymentId"
        AND "CopilotEmbedding"."logId" IS NOT DISTINCT FROM excluded."logId"`;
  }
  await prisma.$executeRaw`
    DELETE FROM "CopilotEmbedding" WHERE "sourceKey" IN (
      SELECT "sourceKey" FROM "CopilotEmbedding" WHERE "indexedAt" < now() - interval '30 days'
      ORDER BY "indexedAt" LIMIT 128 FOR UPDATE SKIP LOCKED
    )`;
  return prisma.$queryRaw<Match[]>`
    SELECT e."sourceKey", 1 - (e.embedding ${vectorSpec.distanceOp} ${JSON.stringify(query)}::${vectorSpec.type}) AS similarity
    ${scope} ORDER BY similarity DESC, e."sourceKey"`;
}

const stopWords = new Set("why what how did can the and this that for from with deployment application has was are you please".split(" "));
function keywords(text: string) {
  return new Set((text.toLowerCase().match(/[a-z0-9_]+/g) || []).filter(word => word.length > 1 && !stopWords.has(word)));
}

export function rankEvidence(candidates: Candidate[], matches: Match[], question: string): Evidence[] {
  const terms = keywords(question);
  const similarities = new Map(matches.map(m => [m.sourceKey, m.similarity]));
  const ranked = candidates.map(item => {
    const words = keywords(item.title + " " + item.text);
    let lexical = 0;
    for (const word of terms) if (words.has(word)) lexical += /\d|_/.test(word) ? 2 : 1;
    const failure = item.kind === "log" && /fail|error|exit code|refused|exception|missing|timeout|denied/i.test(item.title + item.text);
    const compare = item.kind === "comparison" && /compar|previous|chang|rollback|last|revision/i.test(question);
    const score = (similarities.get(item.sourceKey) ?? 0) + 0.4 * Math.min(lexical, 4) +
      (failure ? 0.45 : 0) + (compare ? 1.5 : 0) + (item.kind === "deployment" ? 10 : 0);
    return { item, score };
  }).sort((a, b) => b.score - a.score);
  // Ties preserve the newest-first order of the original log query.
  const result: Evidence[] = [];
  let guides = 0;
  for (const { item } of ranked) {
    if (item.kind === "runbook" && ++guides > 2) continue;
    const { id, kind, title, text, href } = item;
    result.push({ id, kind, title, text, ...(href && { href }) });
    if (result.length === 9) break;
  }
  return result;
}

export async function getEvidence(
  userId: string, deploymentId: string, question: string, signal?: AbortSignal, redactor?: Redactor,
): Promise<Evidence[]> {
  signal?.throwIfAborted();
  const clean = redactor ?? await getScopeRedactor(userId, deploymentId);
  const query = clean(question).trim().slice(0, 900);
  if (!query) throw new ProviderError("input_limit");
  const candidates = await readCandidates(userId, deploymentId, clean);
  const [database] = await prisma.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('"CopilotEmbedding"') IS NOT NULL AS ready`;
  if (!database.ready) return rankEvidence(candidates, [], query);
  const matches = await indexAndSearch(userId, candidates.map(chunk), query, signal);
  signal?.throwIfAborted();
  const available = new Set(matches.map(row => row.sourceKey));
  if (!available.has(`state:${deploymentId}`)) throw new EvidenceScopeError();
  return rankEvidence(candidates.filter(item => available.has(item.sourceKey)), matches, query);
}
