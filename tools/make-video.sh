#!/bin/sh
# The film of the pane, with its music, docs/dashlight-demo.mp4 (about 3.5 MB, 42 seconds, 1080p). Needs node, python3 with
# Pillow, ffmpeg, and Maple Mono installed for the user. The pane in it is the plugin's own renderer playing
# the built-in demo, not a screen recording.
set -e
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
node tools/render-media.mjs panes "$TMP/panes" 30
python3 tools/make-video.py "$TMP/panes" "$TMP/silent.mp4"
# an original piece, synthesised by tools/make-music-drive.py: a calm, confident tech bed, 125 BPM, the scenes on the bar lines
python3 tools/make-music-drive.py "$TMP/music.wav"
ffmpeg -v error -y -i "$TMP/silent.mp4" -i "$TMP/music.wav" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 44100 -shortest -movflags +faststart docs/dashlight-demo.mp4
# the picture that stands for the film in the README, a frame of it with a play button
python3 tools/make-poster.py docs/dashlight-demo.mp4 docs/dashlight-demo-poster.jpg
ls -la docs/dashlight-demo.mp4 docs/dashlight-demo-poster.jpg | awk '{print $5, $9}'
