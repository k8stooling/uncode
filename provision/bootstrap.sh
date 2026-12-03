#!/bin/sh
# uncode guest provisioning, run as root in the background after boot (see overlay/web/src/provision.ts).
#   bootstrap.sh BASE_URL [--force]
# Installs uv, then ansible into /opt/ansible with uv, then runs playbook.yml (fetched from BASE_URL/provision).
# Never blocks the boot: no network or any failure just exits, the next boot retries (stamp = $STATE/done).
set -u
BASE=${1:?usage: bootstrap.sh BASE_URL [--force]}
FORCE=${2:-}
STATE=/var/lib/uncode
mkdir -p "$STATE" || exit 0
exec 9>"$STATE/lock"
flock -n 9 || exit 0                       # one run at a time
[ "$FORCE" = --force ] || [ ! -e "$STATE/done" ] || exit 0

log() { echo "$(date -u +%FT%TZ) bootstrap: $*"; }
export DEBIAN_FRONTEND=noninteractive UV_NO_CACHE=1 UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1
export PATH=/opt/ansible/bin:/usr/local/bin:$PATH

# Network: kw-init brings DHCP up in the background; then the Wisp server must answer too.
/usr/lib/kw/net wait 2>/dev/null
i=0
get() { curl -fsS --max-time 20 -o "$STATE/$1.new" "$BASE/provision/$1" 2>/dev/null; }
until get playbook.yml && get ghtool.yml && get ghdeb.yml; do
	i=$((i + 1))
	[ "$i" -lt 6 ] || { log "no network or no playbook at $BASE/provision, retry at next boot"; exit 0; }
	sleep 10
done
for f in playbook.yml ghtool.yml ghdeb.yml; do mv "$STATE/$f.new" "$STATE/$f"; done

log "start (force=${FORCE:-no})"
if ! command -v uv >/dev/null 2>&1; then
	curl -LsSf --max-time 120 https://astral.sh/uv/install.sh | sh || { log "uv install failed"; exit 0; }
fi
[ -x /opt/ansible/bin/ansible-playbook ] && [ "$FORCE" != --force ] || {
	uv venv --quiet --allow-existing /opt/ansible &&
	uv pip install --quiet --upgrade --python /opt/ansible/bin/python ansible || { log "ansible install failed"; exit 0; }
}

extra=; [ "$FORCE" != --force ] || extra='-e force_update=true'
if timeout 7200 ansible-playbook -i localhost, -c local "$STATE/playbook.yml" $extra; then
	touch "$STATE/done"; log "done"
else
	log "playbook failed, retry at next boot"
fi
exit 0
