#!/bin/sh
# Rebuild the README pictures from the built-in demo: docs/hero.png, docs/demo.gif and the two stills (the film is tools/make-video.sh).
# Needs node and ffmpeg. Run it after a design change, look at the result, then commit docs/.
set -e
cd "$(dirname "$0")/.."
FPS="${FPS:-6}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# the two stills: the busiest second of the demo, on a dark and on a light terminal. The dark one is drawn on the
# background of Ghostty's own dark theme "X" (#050505), the light one on TokyoNight Day's (#e1e2e7)
node tools/render-media.mjs still docs/preview-dark.png dark 050505 22
node tools/render-media.mjs still docs/preview-light.png light e1e2e7 22

# the hero picture: a terminal window with a (made-up) conversation and the pane docked beside it
node tools/render-media.mjs scene docs/hero.png

# the animation: the whole 34 second run of the pane, on a dark terminal. It is silent and plays by itself in a README,
# which a video does not reliably do on GitHub. A palette from what changes between frames, and only the changed
# rectangle written for each one: most of the picture is still, so the file stays small.
node tools/render-media.mjs frames "$TMP/frames" dark 050505 "$FPS"
ffmpeg -v error -y -framerate "$FPS" -i "$TMP/frames/f-%04d.png" \
  -vf "split[a][b];[a]palettegen=max_colors=${COLORS:-160}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
  -loop 0 docs/demo.gif

ls -la docs/hero.png docs/demo.gif docs/preview-dark.png docs/preview-light.png | awk '{print $5, $9}'
