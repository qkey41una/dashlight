#!/bin/sh
# Take new fingerprints for the visual regression scenes in tests/dashboard.test.ts.
# Run it after a design change you meant to make, LOOK at the pictures, then commit the result.
# (tools/preview is not needed: `/deck-demo` shows the same scenes.)
set -e
cd "$(dirname "$0")/.."
OUT=$(claude plugin test 2>&1 || true)
LINES=$(echo "$OUT" | grep -o "GOLDEN [a-z0-9x-]* '[0-9a-f]*:[0-9]*x[0-9]*'" | sort -u)
if [ -z "$LINES" ]; then
  echo "no scene changed: nothing to update"
  exit 0
fi
printf '%s\n' "$LINES" | python3 -c '
import re, sys
path = "tests/dashboard.test.ts"
t = open(path).read()
for line in sys.stdin:
    m = re.match(r"GOLDEN (\S+) \x27(.+)\x27", line.strip())
    if not m:
        continue
    name, fp = m.groups()
    t, n = re.subn(r"(\x27" + re.escape(name) + r"\x27: \x27)[^\x27]*(\x27,)", lambda k: k.group(1) + fp + k.group(2), t, count=1)
    print(("updated " if n else "not found ") + name + " -> " + fp)
open(path, "w").write(t)
'
echo "now run: claude plugin test"
