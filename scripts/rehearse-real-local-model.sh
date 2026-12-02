#!/usr/bin/env bash
# Hosted synthetic-only test. Download first, then isolate network namespace.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${CI:-}" = true
test "$#" = 2
client="$(realpath "$1")"
revision="$2"
test "$(git -C "$client" rev-parse HEAD)" = "$revision"
test "$revision" = d73b881bd61be09b40b761975d42e6a0959a08fc
workspace="$(cd "$(dirname "$0")/.." && pwd)"
root="$(mktemp -d "$RUNNER_TEMP/financeos-ollama-XXXXXX")"
server=''
cleanup() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  rm -rf -- "$root"
}
trap cleanup EXIT
mkdir -p "$root/runtime" "$root/home" "$root/models"
archive="$root/ollama-linux-amd64.tar.zst"
curl --fail --location --retry 2 --max-time 600 --proto '=https' --proto-redir '=https'   https://github.com/ollama/ollama/releases/download/v0.40.14/ollama-linux-amd64.tar.zst -o "$archive"
echo "993e83d08c3d13d17c55009a3e2664c8a25445e644aec3a68bef5abb6abce67d  $archive" | sha256sum --check
tar --zstd -xf "$archive" -C "$root/runtime"
rm "$archive"
ollama="$root/runtime/bin/ollama"
test -x "$ollama"
node="$(command -v node)"
if ss -ltn | grep -Eq ':11434[[:space:]]'; then echo 'Port already occupied'; exit 1; fi
common=(env -i "PATH=/usr/bin:/bin" "HOME=$root/home" "OLLAMA_HOST=127.0.0.1:11434" "OLLAMA_MODELS=$root/models" OLLAMA_NO_CLOUD=1 OLLAMA_NUM_PARALLEL=1)
"${common[@]}" "$ollama" serve > "$root/download.log" 2>&1 &
server=$!
ready=0
for i in $(seq 1 60); do
  if curl -fsS --noproxy '*' http://127.0.0.1:11434/api/version >/dev/null 2>&1; then ready=1; break; fi
  kill -0 "$server"; sleep 1
done
test "$ready" = 1
"${common[@]}" "$ollama" pull qwen2.5:1.5b
manifest="$root/models/manifests/registry.ollama.ai/library/qwen2.5/1.5b"
sha="$(sha256sum "$manifest" | cut -d' ' -f1)"
case "$sha" in 65ec06548149*) ;; *) echo 'Unexpected model manifest digest'; exit 1;; esac
kill "$server"; wait "$server" || true; server=''
# Create a namespace containing only loopback, then drop privileges before
# executing the downloaded runtime or any inference code. No token/env inheritance.
sudo unshare --net -- /bin/bash -c '
  set -euo pipefail
  ip link set lo up
  exec runuser -u "$1" -- env -i PATH=/usr/bin:/bin HOME="$2/home"     OLLAMA_HOST=127.0.0.1:11434 OLLAMA_MODELS="$2/models" OLLAMA_NO_CLOUD=1     OLLAMA_NUM_PARALLEL=1 FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA=0     FINANCEOS_LOCAL_MODEL_ENABLED=1 FINANCEOS_LOCAL_MODEL=qwen2.5:1.5b     /bin/bash -c '"'"'
      set -euo pipefail
      "$1" serve > "$2/offline.log" 2>&1 &
      pid=$!
      trap "kill $pid 2>/dev/null || true; wait $pid 2>/dev/null || true" EXIT
      ready=0
      for i in $(seq 1 60); do
        if curl -fsS --noproxy "*" http://127.0.0.1:11434/api/version >/dev/null 2>&1; then ready=1; break; fi
        kill -0 "$pid"; sleep 1
      done
      test "$ready" = 1
      "$3" "$4" "$5" "$6" "$7"
    '"'"' _ "$3" "$2" "$4" "$5" "$6" "$7" "$8"
' _ "$(id -un)" "$root" "$ollama" "$node" "$workspace/scripts/rehearse-real-local-model.mjs" "$client" "$workspace/real-local-model-report.json" "$sha"
