#!/bin/sh
set -eu

if [ -z "${REDIS_PASSWORD_FILE:-}" ] || [ ! -r "$REDIS_PASSWORD_FILE" ]; then
  echo 'Redis password file is required and must be readable.' >&2
  exit 1
fi

password=$(cat "$REDIS_PASSWORD_FILE")
# Accept conventional CRLF or LF file endings without altering spaces or punctuation.
cr=$(printf '\r')
password=${password%"$cr"}
case "$password" in
  *"$cr"*|*'
'*) echo 'Redis password must be a single line.' >&2; exit 1 ;;
esac
if [ "${#password}" -lt 16 ]; then
  echo 'Redis password must contain at least 16 characters.' >&2
  exit 1
fi

if [ "${1:-}" = '--ping' ]; then
  REDISCLI_AUTH="$password" redis-cli --raw ping | grep -qx PONG
  exit
fi
if [ "${1:-}" = '--info-clients' ]; then
  REDISCLI_AUTH="$password" redis-cli --raw INFO clients
  exit
fi

# Starting in AOF mode on a snapshot-only volume can hide the existing queue.
if [ -f /data/dump.rdb ] && [ ! -s /data/appendonlydir/appendonly.aof.manifest ] && [ ! -s /data/appendonly.aof ]; then
  echo 'Snapshot-only Redis volume detected. Complete the AOF migration in docs/DEVELOPMENT.md before startup.' >&2
  exit 1
fi

# Redis requires scripts, pub/sub, and key access for BullMQ and rate limits,
# but does not need destructive server-admin commands. Reuse a fixed private ACL
# directory so container restarts never accumulate temporary directories.
umask 077
acl_directory=/tmp/cloudscale-redis-acl
rm -rf "$acl_directory"
mkdir -m 0700 "$acl_directory"
acl_file="$acl_directory/users.acl"
digest=$(printf '%s' "$password" | sha256sum | cut -d ' ' -f 1)
printf 'user default reset on #%s ~* &* +@all -flushall -flushdb -shutdown -debug -module -slaveof -replicaof -swapdb -migrate -acl -config|set -config|rewrite\n' "$digest" > "$acl_file"
unset password digest
chown redis:redis "$acl_directory" "$acl_file"
exec docker-entrypoint.sh redis-server --aclfile "$acl_file" "$@"
