#!/usr/bin/env bash
# Run a fixed local GGUF in an isolated network namespace. Never pull images or models.
set -euo pipefail
if [[ $# != 1 || ! -f $1 || $1 != /* || $1 == *:* || $1 == *,* || $1 != *.gguf ]]; then
  echo 'Expected one absolute path to a local GGUF file.' >&2
  exit 2
fi
cd "$(dirname "$0")/.."
test -f dist/index.mjs
image=$(docker image inspect ghcr.io/ggml-org/llama.cpp:server --format '{{.Id}}')
node_image=$(docker image inspect node:20-bookworm-slim --format '{{.Id}}')
snapshot=$(mktemp -d "${TMPDIR:-/tmp}/metrillm-pilot.XXXXXXXX")
trap 'rm -f "$snapshot/model.gguf"; rmdir "$snapshot"' EXIT
cp "$1" "$snapshot/model.gguf"
model=$(shasum -a 256 < "$snapshot/model.gguf" | cut -d' ' -f1)
echo "server=$image node=$node_image model=$model" >&2
id=$(docker run --pull=never --network none --rm --detach \
  --mount "type=bind,src=$snapshot/model.gguf,dst=/model.gguf,readonly" "$image" \
  --host 127.0.0.1 --port 8080 -m /model.gguf --alias "$model" -c 4096 -t 4 -np 1)
trap 'docker stop "$id" >/dev/null || true; rm -f "$snapshot/model.gguf"; rmdir "$snapshot"' EXIT
docker run --pull=never -i --rm --network "container:$id" --read-only --tmpfs /tmp \
  --mount "type=bind,src=$PWD/dist/index.mjs,dst=/pilot.mjs,readonly" \
  -e HOME=/tmp "$node_image" node --input-type=module - <<'JS'
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
for (let i = 0; i < 60; i++) {
  if (await fetch("http://127.0.0.1:8080/health", { signal: AbortSignal.timeout(1000) })
    .then(r => r.ok).catch(() => false)) break;
  if (i === 59) throw new Error("Local engine did not become ready.");
  await wait(500);
}
mkdirSync("/tmp/.metrillm");
const config = '{"autoShare":true,"telemetry":true}';
writeFileSync("/tmp/.metrillm/config.json", config);
try {
  execFileSync(process.execPath, ["/pilot.mjs", "document-pilot"], { stdio: "inherit" });
} finally {
  if (readFileSync("/tmp/.metrillm/config.json", "utf8") !== config ||
      readdirSync("/tmp/.metrillm").length !== 1) throw new Error("Historical storage changed.");
}
JS
