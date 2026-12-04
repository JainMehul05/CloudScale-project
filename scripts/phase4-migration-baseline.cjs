const { cpSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const source = process.argv[2];
const injectFailure = process.argv.includes('--inject-failure');
const stage = mkdtempSync(join(tmpdir(), 'cloudscale-migrations-'));
const schema = join(stage, 'schema.prisma');
const migrations = join(stage, 'migrations');
const foundation = '20261121090000_phase4_foundation';
copyFileSync(join(source, 'schema.prisma'), schema);
mkdirSync(migrations);
const entries = readdirSync(join(source, 'migrations'));
if (!entries.includes(foundation)) throw new Error('Phase 4 migration missing from source');
for (const entry of entries) {
  if (entry < foundation || entry === 'migration_lock.toml' || (entry === foundation && injectFailure)) {
    cpSync(join(source, 'migrations', entry), join(migrations, entry), { recursive: true });
  }
}
const deployArgs = ['/app/node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', schema];
if (injectFailure) {
  const migration = join(migrations, foundation, 'migration.sql');
  const sql = readFileSync(migration, 'utf8');
  if (!/^BEGIN;/i.test(sql) || !/COMMIT;\s*$/i.test(sql)) {
    throw new Error('Expected a transactional Phase 4 migration');
  }
  const marker = 'CloudScale Phase 4 intentional migration rollback';
  const fault = `DO $$ BEGIN PERFORM nextval('phase4_fault_probe'); RAISE EXCEPTION '${marker}'; END; $$;\n`;
  writeFileSync(migration, sql.replace(/COMMIT;\s*$/i, commit => fault + commit));
  const result = spawnSync(process.execPath, deployArgs, { encoding: 'utf8' });
  if (result.error) throw result.error;
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
  const abortedTransaction = output.includes('current transaction is aborted');
  if (result.status !== 1 || !(abortedTransaction || output.includes(marker))) {
    throw new Error(`Expected the injected Prisma migration failure (exit ${result.status}).\n${output}`);
  }
  console.log('Prisma exited after a transaction error. Checking rollback in PostgreSQL.');
} else {
  execFileSync(process.execPath, deployArgs, { stdio: 'inherit' });
}
