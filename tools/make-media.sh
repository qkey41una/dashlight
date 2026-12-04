#!/bin/sh
# Rebuild the README pictures from the built-in demo: docs/hero.png and the two stills (the film is tools/make-video.sh).
# Needs node and ffmpeg. Run it after a design change, look at the result, then commit docs/.
set -e
cd "$(dirname "$0")/.."

# the two stills: the busiest second of the demo, on a dark and on a light terminal
node tools/render-media.mjs still docs/preview-dark.png dark 1a1b26 22
node tools/render-media.mjs still docs/preview-light.png light e1e2e7 22

# the hero picture: a terminal window with a (made-up) conversation and the pane docked beside it
node tools/render-media.mjs scene docs/hero.png

ls -la docs/hero.png docs/preview-dark.png docs/preview-light.png | awk '{print $5, $9}'
