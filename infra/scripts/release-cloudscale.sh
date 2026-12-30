#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/opt/cloudscale
environment=/etc/cloudscale/cloudscale.env

die() { printf '%s\n' "$*" >&2; exit 1; }
usage() { die "Usage: $0 install ARCHIVE SHA256 | activate SHA256 | validate | start | stop | logs"; }

[[ $(id -u) == 0 ]] || die "Run the release script as root."
action=${1:-}
case "$action" in
  install|activate|validate|start|stop|logs) ;;
  *) usage ;;
esac

if [[ $action == install ]]; then
  [[ $# == 3 && $3 =~ ^[a-f0-9]{64}$ && -f $2 ]] || usage
  digest=$(sha256sum -- "$2")
  [[ ${digest%% *} == "$3" ]] || die "Release archive checksum mismatch."
  directory="$root/releases/$3"
  [[ ! -e $directory && ! -L $directory ]] || die "Release is already installed."
  staging=$(mktemp -d "$root/releases/.incoming.XXXXXXXX")
  trap 'rm -r -- "$staging"' EXIT
  # Input is an operator-reviewed, checksum-pinned git archive from the CloudScale repository.
  # The staging parent stays private. Non-root services must read packaged code
  # and migrations after Docker copies or mounts the individual subdirectories.
  (umask 022; tar --extract --gzip --file "$2" --directory "$staging" --no-same-owner --no-same-permissions)
  [[ -f "$staging/docker-compose.yml" && -x "$staging/infra/scripts/release-cloudscale.sh" ]] ||
    die "Release archive is missing the CloudScale deployment files."
  mv -T -- "$staging" "$directory"
  trap - EXIT
  printf 'Installed release %s\n' "$3"
  exit 0
fi

if [[ $action == activate ]]; then
  [[ $# == 2 && $2 =~ ^[a-f0-9]{64}$ ]] || usage
  directory="$root/releases/$2"
else
  [[ $# == 1 ]] || usage
  directory=$(readlink -f "$root/current")
fi

[[ $directory =~ ^/opt/cloudscale/releases/[a-f0-9]{64}$ && -f "$directory/docker-compose.yml" ]] ||
  die "Select an installed CloudScale release."
[[ -f "$environment" && ! -L "$environment" && $(stat -c '%u:%a' "$environment") == 0:600 ]] ||
  die "Set root ownership and permissions 0600 on $environment."

compose() {
  CLOUDSCALE_RELEASE_ID="${directory##*/}" docker compose --project-name cloudscale --project-directory "$directory" --env-file "$environment" \
    -f "$directory/docker-compose.yml" -f "$directory/infra/compose/compose.aws.yml" "$@"
}

validate() {
  local version
  version=$(docker compose version --short)
  version=${version#v}
  [[ $(printf '%s\n' '2.24.4' "$version" | sort -V | head -n 1) == '2.24.4' ]] ||
    die "Docker Compose 2.24.4 or newer is required."
  compose config --format json | python3 -c '
import ipaddress, json, os, re, stat, sys
data = json.load(sys.stdin)
config = data["services"]
web = config["web"]["environment"]
worker = config.get("worker", {}).get("environment", {})
proxy = config["proxy"]["environment"]
database = config["postgres"]["environment"]
keys = [web.get("NEXTAUTH_SECRET", ""), web.get("ENV_ENCRYPTION_KEY", ""), database.get("POSTGRES_PASSWORD", "")]
if len(set(keys)) != 3 or any(not re.fullmatch(r"[0-9a-f]{64}", key) for key in keys):
    sys.exit("Configure three different 64-character hex values for database, session and encryption secrets.")
action_key = web.get("CLOUDSCALE_ACTION_SIGNING_SECRET", "")
if action_key and (not re.fullmatch(r"[0-9a-f]{64}", action_key) or action_key in keys):
    sys.exit("CLOUDSCALE_ACTION_SIGNING_SECRET must be a distinct 64-character hex value when configured.")
redis_secret = data.get("secrets", {}).get("cloudscale_redis", {}).get("file", "")
if not redis_secret:
    sys.exit("Configure CLOUDSCALE_REDIS_SECRET_FILE.")
if os.path.islink(redis_secret) or not os.path.isfile(redis_secret):
    sys.exit("CLOUDSCALE_REDIS_SECRET_FILE must be a regular non-symlink file.")
st = os.stat(redis_secret)
if st.st_mode & 0o007:
    sys.exit("CLOUDSCALE_REDIS_SECRET_FILE must not be world-readable.")
if not ((st.st_uid == 1000 and st.st_mode & stat.S_IRUSR) or (st.st_gid == 1000 and st.st_mode & stat.S_IRGRP)):
    sys.exit("CLOUDSCALE_REDIS_SECRET_FILE must be readable by UID/GID 1000 (node).")
with open(redis_secret, "r", encoding="utf-8") as fh:
    rval = fh.read().strip()
if len(rval) < 16 or rval in keys or (action_key and rval == action_key):
    sys.exit("CLOUDSCALE_REDIS_SECRET_FILE must be at least 16 chars and distinct from other platform secrets.")
if worker.get("CLOUDSCALE_EXECUTION_MODE") == "isolated":
    mounts = {m.get("target"): m.get("source", "") for m in config.get("worker", {}).get("volumes", [])}
    for target in ("/run/cloudscale-builder-tls", "/run/cloudscale-runtime-tls"):
        src = mounts.get(target, "")
        if not src or os.path.islink(src) or not os.path.isdir(src):
            sys.exit(f"Configure a non-symlink TLS directory for {target} in isolated execution mode.")
domain = proxy.get("CLOUDSCALE_DOMAIN", "")
if (len(domain) > 253 or
    not re.fullmatch(r"(?:(?!-)[a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}", domain)):
    sys.exit("Configure a valid public DNS name.")
try:
    networks = [ipaddress.ip_network(value, strict=True) for value in proxy.get("CLOUDSCALE_OPERATOR_CIDRS", "").split()]
    if not networks or any(network.prefixlen == 0 for network in networks):
        raise ValueError
except ValueError:
    sys.exit("Configure specific CIDR ranges for operator access.")
'
  docker info --format '{{.ServerVersion}}'
}

case "$action" in
  validate) validate ;;
  activate)
    exec 9>"$root/activation.lock"
    flock -n 9 || die "Another release activation is running."
    validate
    systemctl is-active --quiet cloudscale-docker-firewall.service || die "Run CloudScale bootstrap first."
    compose build web worker
    compose run --no-deps --rm proxy caddy validate --config /etc/caddy/Caddyfile
    compose stop proxy web worker
    compose up -d --wait --wait-timeout 120 postgres redis
    compose run --rm --no-deps migrate
    compose up -d --wait --wait-timeout 180 web worker proxy
    pointer=$(mktemp "$root/.current.XXXXXXXX")
    ln -sfT "$directory" "$pointer"
    mv -Tf "$pointer" "$root/current"
    install -m 0644 "$directory/infra/scripts/cloudscale.service" /etc/systemd/system/cloudscale.service
    systemctl daemon-reload
    systemctl enable --now cloudscale.service
    ;;
  start)
    validate
    compose up -d --wait --wait-timeout 180 postgres redis web worker proxy
    ;;
  stop) compose stop proxy web worker postgres redis ;;
  logs) compose logs --tail 150 proxy web worker ;;
esac
