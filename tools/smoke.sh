#!/bin/sh
# Load the plugin in a real, non-interactive Claude Code and check that nothing is skipped.
# `claude plugin test` stubs command registration, so a refused command only shows up here.
# Usage: tools/smoke.sh   (run from anywhere; needs the claude CLI)
cd "$(dirname "$0")/.." || exit 1
out=$(timeout 90 claude -p "/deck" --plugin-dir . 2>&1)
if echo "$out" | grep -q "hook skipped\|could not register"; then
  echo "FAIL: a hook was skipped or a command was refused"
  echo "$out" | grep "hook skipped\|could not register" | head -5
  exit 1
fi
echo "ok: plugin loaded, no hook skipped"
