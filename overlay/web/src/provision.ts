// SPDX-License-Identifier: MIT
// selfhost: boot provisioning. Once user space runs, start bootstrap.sh from this origin's /provision
// (unauthenticated, see the chart) detached and as root in the guest. It installs uv + ansible and runs
// the playbook. Never blocks the boot: every failure is swallowed; no network means no provisioning and
// the next boot retries (the script keeps its own stamp in the guest's /var/lib/uncode).
import { execAsRoot } from "./sudo.ts";
import type { KernelHandle } from "./sdk.ts";

// $1 = this page's origin. Runs as root (execAsRoot) and returns at once: the work is a detached job.
// The guest fetches the script itself, through Wisp, so what runs is exactly what the origin serves.
const START_SH = `d=/var/lib/uncode
mkdir -p $d || exit 0
[ ! -e $d/done ] || exit 0
nohup setsid sh -c '
	exec >>/var/lib/uncode/bootstrap.log 2>&1
	/usr/lib/kw/net wait 2>/dev/null
	n=0
	until curl -fsS --max-time 20 -o /var/lib/uncode/bootstrap.sh "$1/provision/bootstrap.sh"; do
		n=$((n + 1)); [ $n -lt 6 ] || exit 0; sleep 10
	done
	exec nice -n 10 sh /var/lib/uncode/bootstrap.sh "$1"
' sh "$1" </dev/null >/dev/null 2>&1 &`;

export async function provisionGuest(vm: KernelHandle, log: (m: string) => void = () => {}): Promise<void> {
	try {
		// Probe first: where /provision is absent the SPA fallback answers with HTML, not a script.
		const r = await fetch("/provision/bootstrap.sh", { cache: "no-cache", signal: AbortSignal.timeout(5000) });
		if (!r.ok || !(await r.text()).startsWith("#!")) return;
		const out = await execAsRoot(vm, START_SH, [location.origin], { timeout: 10000 });
		if (out.exitCode === 0) log("provisioning started in the guest (log: /var/lib/uncode/bootstrap.log)");
	} catch { /* offline or no /provision: the boot is not affected */ }
}
