#!/bin/sh
set -eu
umask 077
base=$(CDPATH='' cd -P "$(dirname "$0")" && pwd)
cd "$base"
name=linggou-agentworks
version=$(cat release.version)
image=$(cat container.image)
address=$(cat internal.ip)
case "$version" in *[!0-9.]*|'') exit 2;; esac
case "$address" in *[!0-9.]*|''|0.0.0.0) exit 2;; esac
test "$(docker image inspect "$image" --format '{{.Id}}')" = "$image"
test -s data/workspace.sqlite
test -s tls/server.crt
test -s tls/server.key
test -s health.cjs
test -s app.env
set --
if grep -Fxq "AGENTWORKS_LAN_ORIGIN=http://$address" app.env; then
  grep -Fxq 'AGENTWORKS_LAN_PORT=8080' app.env
  set -- -p "$address:80:8080/tcp"
fi
release="$base/releases/$version/agentworks"
test -x "$release/bin/node"
if docker container inspect "$name" >/dev/null 2>&1; then
  echo 'A container with the same name already exists. No changes made.' >&2
  exit 1
fi
exec docker run -d --name "$name" --pull=never --restart=unless-stopped \
  --user 26371:26371 --cap-drop ALL --security-opt no-new-privileges:true \
  --pids-limit 180 --memory=2g --read-only --tmpfs /tmp:rw,nosuid,nodev,noexec,size=48m \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \
  --env-file "$base/app.env" --env "APP_RELEASE=$version" \
  --mount "type=bind,src=$release,dst=/agentworks,readonly" \
  --mount "type=bind,src=$base/data,dst=/data" \
  --mount "type=bind,src=$base/tls,dst=/keys,readonly" \
  --mount "type=bind,src=$base/health.cjs,dst=/health.cjs,readonly" \
  --workdir /agentworks -p "$address:443:8443/tcp" "$@" \
  --health-cmd='/agentworks/bin/node /health.cjs' --health-start-period=8s \
  --health-interval=30s --health-timeout=8s --health-retries=3 \
  --stop-timeout=45 --entrypoint /bin/sh "$image" /agentworks/agentworks.sh start
