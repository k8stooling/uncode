#!/bin/sh
# uncode guest provisioning, started by hand: `sudo uncode-provision [--force]` (installed by overlay/web/src/provision.ts).
#   bootstrap.sh BASE_URL [--force]
# Installs uv, then ansible into /opt/ansible with uv, then runs playbook.yml (fetched from BASE_URL/provision).
# Opt-in, never run at boot. No network or any failure just exits: run it again (stamp = $STATE/done).
set -u
BASE=${1:?usage: bootstrap.sh BASE_URL [--force]}
FORCE=${2:-}
STATE=/var/lib/uncode
mkdir -p "$STATE" || exit 0
exec 9>"$STATE/lock"
flock -n 9 || { echo "bootstrap: already running (log: $STATE/bootstrap.log)"; exit 0; }   # one run at a time
[ "$FORCE" = --force ] || [ ! -e "$STATE/done" ] || { echo "bootstrap: already provisioned; sudo uncode-provision --force updates everything"; exit 0; }

log() { echo "$(date -u +%FT%TZ) bootstrap: $*"; }
export DEBIAN_FRONTEND=noninteractive UV_NO_CACHE=1 UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1
export PATH=/opt/ansible/bin:/usr/local/bin:$PATH

# Network: kw-init brings DHCP up in the background; then the Wisp server must answer too.
/usr/lib/kw/net wait 2>/dev/null
i=0
# The playbook and the task files it includes. The rest (provision/files/...) the playbook fetches itself.
FILES="playbook.yml ghtool.yml ghdeb.yml audit.yml krew.yml shell.yml"
get_all() { for f in $FILES; do curl -fsS --max-time 20 -o "$STATE/$f.new" "$BASE/provision/$f" 2>/dev/null || return 1; done; }
until get_all; do
	i=$((i + 1))
	[ "$i" -lt 6 ] || { log "no network or no playbook at $BASE/provision: is the Wisp port-forward up? Run it again"; exit 0; }
	sleep 10
done
for f in $FILES; do mv "$STATE/$f.new" "$STATE/$f"; done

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
	log "playbook failed (see above), run it again"
fi
exit 0
