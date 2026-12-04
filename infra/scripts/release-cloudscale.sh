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
  tar --extract --gzip --file "$2" --directory "$staging" --no-same-owner --no-same-permissions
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
import ipaddress, json, re, sys
config = json.load(sys.stdin)["services"]
web = config["web"]["environment"]
proxy = config["proxy"]["environment"]
database = config["postgres"]["environment"]
keys = [web.get("NEXTAUTH_SECRET", ""), web.get("ENV_ENCRYPTION_KEY", ""), database.get("POSTGRES_PASSWORD", "")]
if len(set(keys)) != 3 or any(not re.fullmatch(r"[0-9a-f]{64}", key) for key in keys):
    sys.exit("Configure three different 64-character hex values for database, session and encryption secrets.")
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
