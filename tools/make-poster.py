#!/usr/bin/env python3
"""The picture that stands for the film in the README: one frame of it, with a play button.

GitHub does not play a video inside a README reliably (not at all for a private repository's own files), so
the README shows this picture, and a click on it opens the .mp4, which GitHub plays in its file viewer.

    python3 tools/make-poster.py <video.mp4> <out.jpg> [second]
"""
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFilter, ImageFont

video, out = sys.argv[1], sys.argv[2]
second = sys.argv[3] if len(sys.argv) > 3 else '15.5'  # the moment the main card turns amber
tmp = os.path.join(tempfile.mkdtemp(), 'frame.png')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', second, '-i', video, '-frames:v', '1', tmp], check=True)
img = Image.open(tmp).convert('RGB')
W, H = img.size
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(layer)
# the free space under the words on the left, so the button covers nothing
cx, cy, r = 120 + 84, int(H * 0.80), 84
# a dark disc under a white triangle, with a soft shadow so it reads on any frame
shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
ImageDraw.Draw(shadow).ellipse((cx - r, cy - r + 8, cx + r, cy + r + 8), fill=(0, 0, 0, 150))
layer.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(18)))
d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(12, 13, 20, 215), outline=(255, 255, 255, 235), width=4)
d.polygon([(cx - 24, cy - 40), (cx - 24, cy + 40), (cx + 48, cy)], fill=(255, 255, 255, 255))
chip = '42 s  ·  with music'
font = ImageFont.truetype(os.path.expanduser('~/Library/Fonts/MapleMono-NF-CN-Medium.ttf'), 30)
tw = d.textlength(chip, font=font)
x0, y0 = cx + r + 30, cy - 29
d.rounded_rectangle((x0, y0, x0 + tw + 44, y0 + 58), 29, fill=(12, 13, 20, 215), outline=(255, 255, 255, 120), width=2)
d.text((x0 + 22, y0 + 10), chip, font=font, fill=(235, 237, 248, 255))
img = Image.alpha_composite(img.convert('RGBA'), layer).convert('RGB').resize((1280, int(1280 * H / W)), Image.LANCZOS)
img.save(out, quality=88, optimize=True)
print('wrote', out, os.path.getsize(out) // 1024, 'KB')
