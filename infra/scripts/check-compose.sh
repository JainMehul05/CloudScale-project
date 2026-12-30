#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export NEXTAUTH_URL=https://cloudscale.example.test
export CLOUDSCALE_DOMAIN=cloudscale.example.test
export CLOUDSCALE_OPERATOR_CIDRS=192.0.2.10/32
export CLOUDSCALE_RELEASE_ID=policy-fixture
# Deliberate fixture values, used only to render the configuration.
export CLOUDSCALE_DB_PASSWORD=$(printf 'a%.0s' {1..64})
export ENV_ENCRYPTION_KEY=$(printf 'b%.0s' {1..64})
export NEXTAUTH_SECRET=$(printf 'c%.0s' {1..64})
export CLOUDSCALE_REDIS_SECRET_FILE=${CLOUDSCALE_REDIS_SECRET_FILE:-/dev/null}

docker compose --env-file "${CLOUDSCALE_POLICY_ENV_FILE:-/dev/null}" -p cloudscale-policy --profile ops -f docker-compose.yml -f infra/compose/compose.aws.yml config --format json |
  node -e '
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { services, networks } = JSON.parse(fs.readFileSync(0, "utf8"));
assert.deepEqual(Object.keys(services).filter(name => services[name].ports?.length), ["proxy"]);
assert.deepEqual(services.proxy.ports.map(port => Number(port.target)).sort((a, b) => a - b), [80, 443]);
assert.deepEqual(Object.keys(services.proxy.networks), ["ingress"]);
for (const name of ["postgres", "redis", "web", "worker", "proxy"]) {
  assert.equal(services[name].restart, "unless-stopped");
}
for (const name of ["postgres", "redis"]) {
  assert.deepEqual(Object.keys(services[name].networks), ["cloudscale-network"]);
  assert.ok(services[name].volumes.length);
}
assert.ok("ingress" in services.web.networks);
assert.ok(!("ingress" in services.worker.networks));
assert.ok(!services.proxy.volumes.some(volume => volume.source === "/var/run/docker.sock"));
assert.ok(!(services.web.volumes || []).some(volume => volume.source === "/var/run/docker.sock"));
assert.ok(!(services.worker.volumes || []).some(volume => volume.source === "/var/run/docker.sock"));
assert.ok(!services.web.environment.DOCKER_HOST);
assert.ok(!services.worker.environment.DOCKER_HOST);
assert.ok(!(services.worker.group_add || []).length);
assert.equal(services.worker.environment.CLOUDSCALE_EXECUTION_MODE, "isolated");
assert.equal(services.worker.environment.CLOUDSCALE_PUBLIC_EXECUTION, "0");
assert.equal(services.worker.environment.CLOUDSCALE_BUILDER_CERT_PATH, "/run/cloudscale-builder-tls");
assert.ok(services.worker.volumes.some(volume => volume.target === "/run/cloudscale-builder-tls" && volume.read_only === true));
assert.ok(services.worker.volumes.every(volume => volume.target !== "/run/cloudscale-builder-tls" || volume.bind?.create_host_path !== true));
assert.equal(services.worker.environment.CLOUDSCALE_RUNTIME_DOCKER_CERT_PATH, "/run/cloudscale-runtime-tls");
assert.ok(services.worker.volumes.some(volume => volume.target === "/run/cloudscale-runtime-tls" && volume.read_only === true));
assert.ok(services.worker.volumes.every(volume => volume.target !== "/run/cloudscale-runtime-tls" || volume.bind?.create_host_path !== true));
const awsCompose = fs.readFileSync("infra/compose/compose.aws.yml", "utf8");
assert.equal((awsCompose.match(/create_host_path:\s*false/g) || []).length, 2);
assert.match(awsCompose, /volumes:\s*!override/);
for (const name of ["web", "worker"]) {
  assert.equal(services[name].read_only, true);
  assert.ok(Number(services[name].mem_limit) > 0);
  assert.ok(Array.isArray(services[name].tmpfs) && services[name].tmpfs.length >= 2);
  assert.ok(services[name].cap_drop.includes("ALL"));
  assert.ok(services[name].security_opt.includes("no-new-privileges:true"));
  assert.ok(services[name].pids_limit > 0);
  assert.equal(services[name].environment.CLOUDSCALE_WORKLOAD_NETWORK, "cloudscale-policy-workloads");
  assert.ok(!services[name].environment.DATABASE_URL.includes("cloudscale123"));
  assert.equal(services[name].environment.REDIS_PASSWORD_FILE, "/run/secrets/cloudscale_redis");
  assert.equal(services[name].environment.CLOUDSCALE_REDIS_AUTH_REQUIRED, "1");
  assert.ok(services[name].secrets.some(secret => secret.source === "cloudscale_redis"));
}
assert.equal(services.redis.environment.REDIS_PASSWORD_FILE, "/run/secrets/cloudscale_redis");
assert.equal(services.redis.command.includes("--appendonly"), true);
assert.ok(services.redis.healthcheck.test.includes("--ping"));
assert.ok(services.redis.secrets.some(secret => secret.source === "cloudscale_redis"));
assert.equal(networks.workloads.name, "cloudscale-policy-workloads");
assert.equal(networks.workloads.driver_opts?.["com.docker.network.bridge.enable_icc"], "false");
assert.equal(services.web.image, "cloudscale-policy-web:policy-fixture");
assert.equal(services.worker.image, "cloudscale-policy-worker:policy-fixture");
assert.equal(services.migrate.image, services.worker.image);
console.log("PASS cloud Compose ingress, network, storage and runtime-secret policies");
'
