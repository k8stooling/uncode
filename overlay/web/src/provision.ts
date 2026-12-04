// SPDX-License-Identifier: MIT
// selfhost: opt-in provisioning. Provisioning takes long (uv, ansible, a dozen downloads, emulated), so
// nothing runs by itself. Once user space runs, the page installs in the guest, as root and idempotently
// (a newer page updates them):
//   /usr/local/sbin/uncode-provision   the command: fetches bootstrap.sh from this origin's /provision and runs it
//   /etc/profile.d/kw-uncode.sh        a banner for interactive shells until /var/lib/uncode/done exists
//   /etc/uncode/{origin,hint}          where /provision is, and the deployment's hint for a missing network
// Never blocks the boot: every failure is swallowed (offline, or no /provision on this origin).
import { execAsRoot } from "./sudo.ts";
import type { KernelHandle } from "./sdk.ts";

const COMMAND_SH = `#!/bin/sh
# Provision this VM: uv, ansible, then provision/playbook.yml of the site that served this page.
#   uncode-provision [--force]     --force: update everything to the latest versions
[ "$(id -u)" = 0 ] || exec sudo -n "$0" "$@"
d=/var/lib/uncode
o=$(cat /etc/uncode/origin 2>/dev/null) || { echo "no /etc/uncode/origin: reload the page" >&2; exit 1; }
mkdir -p $d
if ! curl -fsS --max-time 20 -o $d/bootstrap.sh "$o/provision/bootstrap.sh"; then
	echo "cannot fetch $o/provision/bootstrap.sh: is the network (Wisp server) up?" >&2
	[ ! -s /etc/uncode/hint ] || cat /etc/uncode/hint >&2
	exit 1
fi
echo "provisioning; log: $d/bootstrap.log (running it again resumes)"
nice -n 10 sh $d/bootstrap.sh "$o" "$@" 2>&1 | tee -a $d/bootstrap.log
`;

const BANNER_SH = `# uncode: a reminder until this VM is provisioned (written by the page at every boot).
if [ -t 1 ] && [ ! -e /var/lib/uncode/done ]; then
	case $- in
	*i*)
		printf '\\033[33m%s\\033[0m\\n' \\
			'This VM is not provisioned yet (uv, ansible, kubectl, helm, ...).' \\
			'  Run:  sudo uncode-provision      (takes a long time: start it inside tmux)' \\
			'  Log:  /var/lib/uncode/bootstrap.log      Update later: sudo uncode-provision --force'
		[ -s /etc/uncode/hint ] && printf '\\033[33m  %s\\033[0m\\n' "$(cat /etc/uncode/hint)"
		;;
	esac
fi
`;

// $1 origin, $2 hint, $3 the command, $4 the banner.
const INSTALL_SH = `mkdir -p /etc/uncode /var/lib/uncode /usr/local/sbin /etc/profile.d || exit 0
printf '%s\\n' "$1" > /etc/uncode/origin
printf '%s\\n' "$2" > /etc/uncode/hint
printf '%s' "$3" > /usr/local/sbin/uncode-provision && chmod 755 /usr/local/sbin/uncode-provision
printf '%s' "$4" > /etc/profile.d/kw-uncode.sh && chmod 644 /etc/profile.d/kw-uncode.sh`;

export async function provisionGuest(vm: KernelHandle, log: (m: string) => void = () => {}): Promise<void> {
	try {
		// Probe first: where /provision is absent the SPA fallback answers with HTML, not a script.
		const r = await fetch("/provision/bootstrap.sh", { cache: "no-cache", signal: AbortSignal.timeout(5000) });
		if (!r.ok || !(await r.text()).startsWith("#!")) return;
		const hint = await fetch("/config.json", { cache: "no-cache", signal: AbortSignal.timeout(3000) })
			.then((c) => c.json() as Promise<{ provisionHint?: unknown }>)
			.then((c) => (typeof c.provisionHint === "string" ? c.provisionHint : ""), () => "");
		const out = await execAsRoot(vm, INSTALL_SH, [location.origin, hint, COMMAND_SH, BANNER_SH], { timeout: 10000 });
		if (out.exitCode === 0) log("provisioning is opt-in: run `sudo uncode-provision` in the guest");
	} catch { /* offline or no /provision: the boot is not affected */ }
}
