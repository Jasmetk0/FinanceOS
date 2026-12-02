#!/usr/bin/env bash
# Hosted synthetic-only test. Download first, then isolate network namespace.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${CI:-}" = true
test "$#" = 2
client="$(realpath "$1")"
revision="$2"
test "$(git -C "$client" rev-parse HEAD)" = "$revision"
test "$revision" = 40557f7aa74740fbd4079b4c15605b574e9b8478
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
# Acquire the original registry manifest without a running model service.
# The public catalog advertises 65ec06548149; full digest independently
# recorded at https://heresy.hashnode.dev/airt-lab-01-setting-up-your-ai-red-team-lab
# Never accept a newly observed digest as the expected value.
expected='65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b'
registry='https://registry.ollama.ai/v2/library/qwen2.5'
manifest="$root/models/manifests/registry.ollama.ai/library/qwen2.5/1.5b"
mkdir -p "$(dirname "$manifest")" "$root/models/blobs"
curl --fail --silent --show-error --max-time 30 --max-filesize 65536 --proto '=https' \
  -H 'Accept: application/vnd.docker.distribution.manifest.v2+json' \
  "$registry/manifests/1.5b" -o "$manifest"
sha="$(sha256sum "$manifest" | cut -d' ' -f1)"
echo "Registry manifest SHA-256: $sha"
test "$sha" = "$expected"
# Validate manifest shape and all layer names/sizes before network requests.
"$node" --input-type=module - "$manifest" > "$root/layers.tsv" <<'NODE'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const m=JSON.parse(readFileSync(process.argv[2],"utf8"));
assert.equal(m.schemaVersion,2);
assert.equal(m.mediaType,"application/vnd.docker.distribution.manifest.v2+json");
assert.ok(Array.isArray(m.layers)&&m.layers.length>=1&&m.layers.length<=12);
const all=[m.config,...m.layers];
assert.equal(m.layers.filter(x=>x.mediaType==="application/vnd.ollama.image.model").length,1);
let total=0;
const seen=new Set();
for(const x of all){
 assert.match(x.digest,/^sha256:[a-f0-9]{64}$/);
 assert.ok(Number.isSafeInteger(x.size)&&x.size>0&&x.size<=2_000_000_000);
 assert.ok(!seen.has(x.digest));seen.add(x.digest);
 total+=x.size;
 console.log(x.digest+"\t"+x.size);
}
assert.ok(total<=2_000_000_000);
NODE
while IFS=$'\t' read -r blob size; do
  file="$root/models/blobs/${blob/:/-}"
  curl --fail --silent --show-error --location --max-redirs 5 --retry 2 --max-time 600 \
    --max-filesize "$size" --proto '=https' --proto-redir '=https' \
    "$registry/blobs/$blob" -o "$file"
  test "$(stat -c %s "$file")" = "$size"
  echo "${blob#sha256:}  $file" | sha256sum --check
done < "$root/layers.tsv"
echo 'Registry manifest and every referenced layer verified; no inference has run.'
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
