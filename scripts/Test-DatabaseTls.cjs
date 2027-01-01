// Disposable PostgreSQL TLS fixture. No existing container, database or credentials are used.
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const { prismaConnectionOptions } = require('../packages/database.cjs');

const dir = mkdtempSync(join(tmpdir(), 'cloudscale-tls-fixture-'));
const name = `cloudscale-tls-fixture-${randomUUID().slice(0, 12)}`;
const openssl = process.env.CLOUDSCALE_OPENSSL || 'openssl';
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const docker = (...args) => run('docker', args);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function generate(stem, host) {
  run(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${host}`,
    '-addext', `subjectAltName=DNS:${host}`, '-keyout', join(dir, `${stem}.key`), '-out', join(dir, `${stem}.crt`)]);
}

async function query(options) {
  const prisma = new PrismaClient(options);
  try { return await prisma.$queryRaw`SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()`; }
  finally { await prisma.$disconnect(); }
}

async function main() {
  let started = false;
  try {
    generate('server', 'localhost');
    generate('wrong', 'localhost');
    docker('run', '--rm', '-d', '--name', name, '--label', 'cloudscale.test=tls-fixture',
      '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD=fixture',
      '--mount', `type=bind,src=${dir},dst=/fixture,readonly`, 'postgres:16', 'sh', '-c',
      'cp /fixture/server.crt /tmp/cs.crt; cp /fixture/server.key /tmp/cs.key; chown postgres:postgres /tmp/cs.crt /tmp/cs.key; chmod 600 /tmp/cs.key; exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/cs.crt -c ssl_key_file=/tmp/cs.key');
    started = true;
    for (let i = 0; i < 40; i++) {
      try { docker('exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'); break; }
      catch (error) { if (i === 39) throw error; await pause(500); }
    }
    const port = docker('port', name, '5432/tcp').split(':').at(-1);
    const db = host => `postgresql://postgres:fixture@${host}:${port}/postgres?sslmode=require&connect_timeout=3`;
    const ca = readFileSync(join(dir, 'server.crt'), 'utf8');
    const baseline = await query({ datasourceUrl: db('127.0.0.1') }).then(() => 'accepted', () => 'rejected');
    console.log(`Baseline sslmode=require with untrusted certificate/host mismatch: ${baseline}`);
    assert.deepEqual(await query(prismaConnectionOptions({ DATABASE_URL: db('localhost'), DATABASE_SSL_CA: ca })), [{ ssl: true }]);
    console.log('PASS correct CA and hostname');
    await assert.rejects(query(prismaConnectionOptions({ DATABASE_URL: db('localhost'), DATABASE_SSL_CA_FILE: join(dir, 'wrong.crt') })));
    console.log('PASS wrong CA rejected');
    await assert.rejects(query(prismaConnectionOptions({ DATABASE_URL: db('127.0.0.1'), DATABASE_SSL_CA: ca })));
    console.log('PASS wrong hostname rejected');
    assert.throws(() => prismaConnectionOptions({ DATABASE_URL: db('localhost') }), /required for database TLS/);
    assert.throws(() => prismaConnectionOptions({ DATABASE_URL: db('localhost').replace('sslmode=require', 'sslmode=disable'), DATABASE_SSL_REQUIRED: '1' }), /required for database TLS/);
    console.log('PASS missing CA rejected');
  } finally {
    if (started) docker('rm', '-f', name);
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch(error => { console.error('TLS fixture failed:', error.code || error.name); process.exitCode = 1; });
