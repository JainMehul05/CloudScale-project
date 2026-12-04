#!/usr/bin/env bash
set -euo pipefail

[[ $(id -u) == 0 ]] || { echo "Run bootstrap as root." >&2; exit 1; }
. /etc/os-release
[[ "$ID:$VERSION_ID:$(uname -m)" == ubuntu:24.04:x86_64 ]] ||
  { echo "CloudScale bootstrap requires Ubuntu 24.04 x86-64." >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends docker.io docker-compose-v2 ca-certificates curl iptables openssl python3
install -d -m 0700 /etc/cloudscale /opt/cloudscale /opt/cloudscale/releases

install -m 0644 /dev/null /etc/systemd/system/cloudscale-docker-firewall.service
cat >/etc/systemd/system/cloudscale-docker-firewall.service <<'UNIT'
[Unit]
Description=Prevent Docker bridge workloads from reaching EC2 metadata
After=docker.service
Requires=docker.service
PartOf=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -ec '/usr/sbin/iptables -w -C DOCKER-USER -d 169.254.169.254/32 -j REJECT || /usr/sbin/iptables -w -I DOCKER-USER -d 169.254.169.254/32 -j REJECT'

[Install]
WantedBy=docker.service
UNIT

systemctl daemon-reload
systemctl enable --now docker.service
systemctl enable --now cloudscale-docker-firewall.service
if ! systemctl is-active --quiet snap.amazon-ssm-agent.amazon-ssm-agent.service &&
   ! systemctl is-active --quiet amazon-ssm-agent.service; then
  echo "Systems Manager Agent is inactive. Verify that the image has Canonical's EC2 SSM Agent." >&2
fi
docker version --format 'Docker Server {{.Server.Version}}'
docker compose version
echo "Host prepared. Install a verified CloudScale release and provision runtime secrets to start the platform."
