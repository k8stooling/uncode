# kubectl helpers (uncode). Generic: kubectl, jq, highlight and python3 only; kg needs the krew plugin neat.
# oh-my-zsh's kubectl plugin defines aliases with some of these names, and a function cannot replace an alias.
unalias k kn kp kr kg kla kns 2>/dev/null

k() {
  local -a hl_opts=(--out-format=truecolor --style=github)

  # ----------------------------------------------------------------
  # Only use highlight when it exists on the system
  # ----------------------------------------------------------------
  if (( $+commands[highlight] )); then
    if   [[ " $@ " =~ " -o ?yaml " || " $@ " =~ " -oyaml" ]]; then
      command kubectl "$@" | highlight --syntax=yaml "${hl_opts[@]}"
    elif [[ " $@ " =~ " -o ?json " || " $@ " =~ " -ojson" ]]; then
      command kubectl "$@" | highlight --syntax=json "${hl_opts[@]}"
    else
      command kubectl "$@"
    fi
  else
    # fallback: just run kubectl if highlight isn’t installed
    command kubectl "$@"
  fi
}

kn() {
  emulate -L zsh
  setopt localoptions noshwordsplit

  local truncate=false
  local color=true
  local kargs=()

  # --- Parse arguments ---
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --truncate) truncate=true; shift ;;
      --no-color) color=false; shift ;;
      --) shift; kargs+=("$@"); break ;;
      *) kargs+=("$1"); shift ;;
    esac
  done

  # --- Collect data rows from kubectl ---
  rows=()
  while IFS=$'\t' read -r name instance itype ctype zone pool ready cts; do
    rows+=("$name|$instance|$itype|$ctype|$zone|$pool|$ready|$cts")
  done < <(
    kubectl get nodes -o json "${kargs[@]}" | jq -r '
      .items[] |
      [
        # NAME (strip .region.compute.internal)
        (.metadata.name | sub("\\.[^.]+\\.compute\\.internal$"; "")),
        # INSTANCE
        (.spec.providerID // "" | sub("^aws:///[^/]+/"; "")),
        # ITYPE
        (.metadata.labels["node.kubernetes.io/instance-type"] // "-"),
        # CTYPE
        (.metadata.labels["karpenter.sh/capacity-type"] // "-"),
        # ZONE
        (
          .metadata.labels["topology.k8s.aws/zone-id"] //
          .metadata.labels["topology.kubernetes.io/zone"] //
          "-"
        ),
        # POOL
        (
          .metadata.labels["giantswarm.io/machine-pool"] //
          .metadata.labels["karpenter.sh/nodepool"] //
          .metadata.labels["eks.amazonaws.com/nodegroup"] //
          "-"
        ),
        # READY raw
        (.status.conditions[]? | select(.type=="Ready") | .status) // "Unknown",
        # CREATION TIMESTAMP
        .metadata.creationTimestamp
      ] | @tsv
    '
  )

  # Headers
  headers=("NAME" "INSTANCE" "TYPE" "CTYPE" "ZONE" "NODEPOOL" "READY" "")
  cols=${#headers[@]}

  # --- Build matrix ---
  matrix=()

  for row in $rows; do
    IFS='|' read -r name instance itype ctype zone pool ready cts <<< "$row"

    # Fargate normalization
    if [[ $instance == *fargate* ]]; then
      instance="-"
      [[ $itype == "-" ]] && itype="fargate"
    fi

    # Ready coloring
    if [[ $ready == "True" ]]; then
      ready_text="Ready"
      $color && ready=$'\033[32mReady\033[0m'
    else
      ready_text="NotReady"
      $color && ready=$'\033[31mNotReady\033[0m'
    fi

    # Age calculation
    if [[ -n $cts ]]; then
      now=$(date -u +%s)
      created=$(date -u -d "$cts" +%s 2>/dev/null || gdate -u -d "$cts" +%s)
      (( delta = now - created ))
      (( delta < 0 )) && delta=0

      if (( delta < 3600 )); then
        age="$((delta/60))m"
      elif (( delta < 86400 )); then
        age="$((delta/3600))h"
      else
        d=$((delta/86400))
        h=$(((delta%86400)/3600))
        age="${d}d${h}h"
      fi
    else
      age="-"
    fi

    # Optional truncation
    if $truncate; then
      (( ${#name} > 35 )) && name="${name[1,32]}..."
      (( ${#pool} > 20 )) && pool="${pool[1,17]}..."
    fi

    matrix+=("$name|$instance|$itype|$ctype|$zone|$pool|$ready|$age")
  done

  # --- Compute dynamic widths ---
  widths=()
  for ((i=1; i<=cols; i++)); do
    max=${#headers[$i]}
    for row in $matrix; do
      IFS='|' read -r -A f <<< "$row"
      plain=${f[$i]//\033\[[0-9;]##m/}  # strip ANSI color for width
      (( ${#plain} > max )) && max=${#plain}
    done
    widths+=($max)
  done

  # --- Print header ---
  for ((i=1; i<=cols; i++)); do
    printf "%-*s" "$widths[$i]" "${headers[$i]}"
    (( i < cols )) && printf "  "
  done
  printf "\n"

  # --- Print rows ---
  for row in $matrix; do
    IFS='|' read -r -A f <<< "$row"
    for ((i=1; i<=cols; i++)); do
      plain=${f[$i]//\033\[[0-9;]##m/}
      pad=$(( widths[$i] - ${#plain} ))
      printf "%s%*s" "${f[$i]}" "$pad" ""
      (( i < cols )) && printf "  "
    done
    printf "\n"
  done
}




kp() { python3 - "$@" <<'EOF'
import sys, json, subprocess
from datetime import datetime, timezone

GREEN = "\033[32m"
RED   = "\033[31m"
RESET = "\033[0m"

pod_args = sys.argv[1:]

# Extract context/kubeconfig flags for the nodes call
node_args = []
skip_next = False
for i, arg in enumerate(pod_args):
    if skip_next:
        skip_next = False
        continue
    if arg in ("--context", "--kubeconfig"):
        node_args.extend(pod_args[i:i+2])
        skip_next = True
    elif arg.startswith("--context=") or arg.startswith("--kubeconfig="):
        node_args.append(arg)

# Get pods
pods_json = subprocess.run(
    ["kubectl","get","pods","-o","json", *pod_args],
    capture_output=True, text=True, check=True
).stdout
pods = json.loads(pods_json)["items"]

# Get nodes
nodes_json = subprocess.run(
    ["kubectl","get","nodes","-o","json", *node_args],
    capture_output=True, text=True, check=True
).stdout
nodes = json.loads(nodes_json)["items"]

node_info = {}
for n in nodes:
    name = n["metadata"]["name"].split(".")[0]
    labels = n["metadata"].get("labels", {})
    node_info[name] = {
        "machine": labels.get("node.kubernetes.io/instance-type","-"),
        "cty":     labels.get("karpenter.sh/capacity-type","-"),
        "pool":    labels.get("karpenter.sh/nodepool",
                   labels.get("giantswarm.io/machine-pool",
                   labels.get("eks.amazonaws.com/nodegroup","-"))),
        "zone":    labels.get("topology.kubernetes.io/zone",
                   labels.get("topology.k8s.aws/zone-id","-")),
    }

# Collect rows first (so we can compute widths)
rows = []
now = datetime.now(timezone.utc)

for p in pods:
    name = p["metadata"]["name"]
    node = p["spec"].get("nodeName","-")
    short_node = node.split(".")[0] if node != "-" else "-"
    containers = p.get("status",{}).get("containerStatuses",[])
    total = len(containers)
    ready_count = sum(1 for c in containers if c.get("ready"))
    ready_raw = f"{ready_count}/{total}" if total else "-"
    ready_colored = ready_raw
    if total:
        ready_colored = (GREEN if ready_count == total else RED) + ready_raw + RESET

    status = p.get("status",{}).get("phase","-")
    for c in containers:
        state = c.get("state",{})
        if "waiting" in state:
            status = state["waiting"].get("reason", status)
            break
        if "terminated" in state:
            status = state["terminated"].get("reason", status)
            break

    restarts = str(sum(c.get("restartCount",0) for c in containers))

    ts = p["metadata"].get("creationTimestamp")
    if ts:
        dt = datetime.fromisoformat(ts.replace("Z","+00:00"))
        delta = now - dt
        if delta.days > 0:
            age = f"{delta.days}d{delta.seconds//3600}h"
        elif delta.seconds >= 3600:
            age = f"{delta.seconds//3600}h"
        else:
            age = f"{delta.seconds//60}m"
    else:
        age = "-"

    info = node_info.get(short_node,{})
    machine = info.get("machine","-")
    cty = info.get("cty","-")
    pool = info.get("pool","-")
    zone = info.get("zone","-")
    podip = p.get("status",{}).get("podIP","-")

    rows.append([
        name, ready_colored, status, restarts, age,
        podip, short_node, machine, cty, pool, zone
    ])

# Column titles
headers = ["NAME","READY","STATUS","RESTARTS","AGE","PODIP","NODE","MACHINE","CTY","NODEPOOL","ZONE"]

# Compute widths
widths = []
for col_idx in range(len(headers)):
    max_content_width = max(len(row[col_idx].replace(GREEN,"").replace(RED,"").replace(RESET,"")) for row in rows)
    widths.append(max(max_content_width, len(headers[col_idx])))

# Print header
line = " ".join(h.ljust(widths[i]) for i,h in enumerate(headers))
print(line)

# Print rows
for r in rows:
    out = []
    for i, cell in enumerate(r):
        # compute printable width (strip color codes)
        plain = cell.replace(GREEN,"").replace(RED,"").replace(RESET,"")
        pad = widths[i] - len(plain)
        out.append(cell + " " * pad)
    print(" ".join(out))

EOF
}


kr() {
  kubectl get rolebinding -o jsonpath='{range .items[*]}{.metadata.namespace}{"\t"}{.metadata.name}{"\t"}{.roleRef.kind}/{.roleRef.name}{"\t"}{.subjects[0].name}{"\n"}{end}' $@ | column -N namespace,name,role,group -t
}

kg() {
  k neat get -- $@ -o yaml  
}

alias kns="kubectl config set-context --current --namespace"

kla() {
  kubectl get "$@" -o yaml | yq '.metadata.labels'
}
