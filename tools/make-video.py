#!/usr/bin/env python3
"""Builds docs/dashlight-demo.mp4: a 42 second film of the pane, from the built-in demo.

The pane is real: every frame is drawn by the plugin's own renderer (tools/render-media.mjs panes), not
recorded. This script adds the stage around it (background, type, the lit outline of each card as it is
talked about) as still layers, and lets ffmpeg place them in time. Needs python3 with Pillow, ffmpeg, and
Maple Mono in ~/Library/Fonts (the font the pane itself is drawn in).

    python3 tools/make-video.py <panes-dir> <out.mp4>
"""
import math
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

PANES, OUT = sys.argv[1], sys.argv[2]
W, H, FPS = 1920, 1080, 30
# the film is 22 bars of 1.92 s (125 BPM, tools/make-music-pulse.py): the pane arrives on the first downbeat,
# and every scene begins on a bar line, so the picture changes on the beat
BAR = 1.92
INTRO, DEMO = 2 * BAR, 34.0
TOTAL = 22 * BAR
OUTRO = TOTAL - INTRO - DEMO

FONTS = os.path.expanduser('~/Library/Fonts/MapleMono-NF-CN-')
def font(weight, size):
    return ImageFont.truetype(FONTS + weight + '.ttf', size)

# the pane's own palette (dark)
# Ghostty's dark theme "X": near-black, a warm white
INK = (5, 5, 5)
TEXT = (247, 241, 255)
SOFT = (196, 192, 210)
DIM = (140, 138, 153)
BLUE, GREEN, AMBER, PURPLE, ORANGE = (78, 161, 255), (63, 224, 138), (255, 194, 75), (157, 140, 255), (217, 119, 87)

# ------------------------------------------------------------------ where the pane sits
first = Image.open(os.path.join(PANES, 'p-0000.png'))
PW, PH = first.size
PX, PY = W - PW - 150, (H - PH) // 2
PLATE = 22  # the surface the pane sits on, around it

# card bands, read from the pane itself: the left edge of every card is a stroke, so the runs of drawn
# pixels down that column are the cards
mid = Image.open(os.path.join(PANES, 'p-0660.png')).convert('RGBA')
col = [mid.getpixel((2, y))[3] > 40 for y in range(PH)]
bands, start = [], None
for y, on in enumerate(col + [False]):
    if on and start is None:
        start = y
    if not on and start is not None:
        if y - start > 30:
            bands.append((start, y))
        start = None
print('cards found in the pane (y ranges):', bands, file=sys.stderr)
# the pane is drawn 44 rows tall to fit the frame: the setup and docs cards do not fit in that height
NAMES = ['usage', 'activity', 'changes', 'advisor', 'main', 'agent']
if len(bands) != len(NAMES):
    sys.exit('expected %d cards, found %d: the layout changed, update NAMES in tools/make-video.py' % (len(NAMES), len(bands)))
CARD = dict(zip(NAMES, bands))
us = CARD['usage']
# rows inside the usage card: the three bars, then the window bar and its legend
# measured on the frames: the three bars end 78px into the card, the window bar and its legend follow
# (each box is drawn 6px larger than this, so these stop short of the next row)
BARS = (us[0] + 8, us[0] + 74)
WINDOW = (us[0] + 88, us[1] - 9)

# ------------------------------------------------------------------ the background
def background():
    img = Image.new('RGB', (W, H), INK)
    px = img.load()
    for y in range(H):
        t = y / H
        c = tuple(int(INK[i] * (1 - t) + (INK[i] + 4) * t) for i in range(3))
        for x in range(W):
            px[x, y] = c
    # a soft light, off to the pane's side: neutral, so the black stays black
    glow = Image.new('RGB', (W, H), (0, 0, 0))
    ImageDraw.Draw(glow).ellipse((PX - 380, PY - 160, PX + PW + 380, PY + PH + 160), fill=(40, 40, 46))
    glow = glow.filter(ImageFilter.GaussianBlur(190))
    img = ImageChops.add(img, glow.point(lambda v: int(v * 0.55)))
    d = ImageDraw.Draw(img)
    # a very faint dot grid
    for gy in range(40, H, 40):
        for gx in range(40, W, 40):
            d.point((gx, gy), fill=(30, 30, 34))
    # a quiet signature, and the honest caption
    d.ellipse((120, 80, 134, 94), fill=ORANGE)
    d.text((148, 71), 'dashlight', font=font('Bold', 30), fill=TEXT)
    d.text((120, H - 62), 'The built-in demo run, drawn by the plugin. Illustrative, not a real session.', font=font('Regular', 20), fill=DIM)
    return img

def plate():
    """The surface the pane sits on, with its shadow: its own layer, so it comes and goes with the pane."""
    surf = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    box = (PX - PLATE, PY - PLATE, PX + PW + PLATE, PY + PH + PLATE)
    ImageDraw.Draw(surf).rounded_rectangle(box, 22, fill=(0, 0, 0, 200))
    out = surf.filter(ImageFilter.GaussianBlur(40))
    top = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(top).rounded_rectangle(box, 22, fill=(12, 12, 14, 255), outline=(44, 44, 50, 255), width=1)
    return Image.alpha_composite(out, top)

# ------------------------------------------------------------------ type
def wrap(draw, text, fnt, width):
    lines, cur = [], ''
    for word in text.split():
        trial = (cur + ' ' + word).strip()
        if draw.textlength(trial, font=fnt) <= width:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines

def glow_box(layer, box, color, radius=14):
    """A card lit from the edge: a soft halo, a faint wash, a clean outline."""
    x0, y0, x1, y1 = box
    halo = Image.new('RGBA', layer.size, (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.rounded_rectangle(box, radius, outline=color + (255,), width=6)
    halo = halo.filter(ImageFilter.GaussianBlur(14))
    layer.alpha_composite(halo)
    wash = Image.new('RGBA', layer.size, (0, 0, 0, 0))
    ImageDraw.Draw(wash).rounded_rectangle(box, radius, fill=color + (22,))
    layer.alpha_composite(wash)
    ImageDraw.Draw(layer).rounded_rectangle(box, radius, outline=color + (255,), width=2)

def beat(label, headline, sub, color, targets):
    """The left-hand words for one moment, and the lit outline of the card(s) they are about."""
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x = 120
    head_font, sub_font = font('ExtraBold', 60), font('Regular', 30)
    head = wrap(d, headline, head_font, 940)
    body = wrap(d, sub, sub_font, 880)
    block = 44 + len(head) * 80 + 22 + len(body) * 46
    y = (H - block) // 2 - 10
    d.ellipse((x, y + 8, x + 16, y + 24), fill=color)
    d.text((x + 32, y), label, font=font('Medium', 26), fill=color)
    y += 56
    for line in head:
        d.text((x, y), line, font=head_font, fill=TEXT)
        y += 80
    y += 14
    for line in body:
        d.text((x, y), line, font=sub_font, fill=SOFT)
        y += 46
    mid_y = (y - block // 2 - 20)
    right = x + int(max([d.textlength(l, font=head_font) for l in head] + [d.textlength(l, font=sub_font) for l in body]))
    # the lit outline(s) on the pane, and a line from the words to them
    ends = []
    for (y0, y1, x0, x1) in targets:
        box = (PX + x0 - 6, PY + y0 - 6, PX + x1 + 6, PY + y1 + 6)
        glow_box(layer, box, color)
        ends.append(((box[1] + box[3]) // 2, box[0]))
    d = ImageDraw.Draw(layer)
    ty, tx = ends[0]
    # an elbow: out from the words, across to the card's height, then in
    elbow = max(right + 40, 1000)
    d.line([(right + 24, mid_y), (elbow, mid_y), (elbow, ty), (tx - 4, ty)], fill=color + (210,), width=2, joint='curve')
    d.ellipse((tx - 10, ty - 6, tx + 2, ty + 6), fill=color)
    return layer

def card(headline, sub, extra=None):
    """The opening and closing cards: centred, with nothing else on the screen."""
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    def centred(text, fnt, y, fill):
        d.text(((W - d.textlength(text, font=fnt)) / 2, y), text, font=fnt, fill=fill)
    centred(headline, font('ExtraBold', 168), 340, TEXT)
    centred(sub, font('Medium', 46), 560, SOFT)
    if extra:
        centred(extra, font('Regular', 28), 640, DIM)
    return layer

FULL = (4, 636)  # the pane's width, for a highlight across a whole card
def across(band, pad=0):
    return (band[0] - pad, band[1] + pad, 2, PW - 2)

# ------------------------------------------------------------------ the film's timeline (seconds on the demo clock + INTRO)
T = lambda s: INTRO + s
timeline = [
    # (name, layer, start, end, slides)
    ('intro', card('dashlight', 'A live dashboard for Claude Code.', 'Limits, cost, agents and files, in one pane.'), 0.2, INTRO + 0.4, False),
    ('b1', beat('usage', 'Know before it runs out.', 'Context, five-hour and weekly limits, with a forecast of when you will hit them.', BLUE, [(BARS[0], BARS[1], 2, PW - 2)]), 3.84, 9.36, True),
    ('b2', beat('subagents', 'Every agent, with its cost.', 'Each card shows what the subagent has cost and how full its context is.', GREEN, [across(CARD['agent'])]), 9.60, 13.20, True),
    ('b3', beat('waiting', 'It stops for you. You will know.', 'The main card turns amber and says what it waits on. The band says it too, and one message shows.', AMBER, [across(CARD['main'])]), 13.44, 17.04, True),
    ('b4', beat('advisor', 'A second opinion, on call.', 'At the moments that matter, the advisor reads the whole session.', PURPLE, [across(CARD['advisor'])]), 17.28, 20.88, True),
    ('b5', beat('changes', 'Every edit, every check.', 'The files Claude changed with lines added and removed, and each permission check as a shape, not only a colour.', BLUE, [across(CARD['changes'])]), 21.12, 26.64, True),
    ('b6', beat('context', 'See what fills the window.', 'System, MCP, memory and messages, and every compaction marked where it happened.', ORANGE, [(WINDOW[0], WINDOW[1], 2, PW - 2)]), 26.88, 32.40, True),
    ('b7', beat('calm', 'Nothing jumps.', 'Every box keeps its place. Only what is inside it changes, so it reads at a glance.', SOFT, [(0, PH, 2, PW - 2)]), 32.64, 36.24, True),
    ('outro', card('dashlight', 'Open source. MIT licensed.', 'A plugin for Claude Code.'), 20 * BAR, TOTAL, False),
]

# ------------------------------------------------------------------ build the layers and the ffmpeg graph
tmp = tempfile.mkdtemp(prefix='dashlight-video-')
bg_path = os.path.join(tmp, 'bg.png')
background().save(bg_path)
inputs = ['-loop', '1', '-framerate', str(FPS), '-t', str(TOTAL), '-i', bg_path,
          '-framerate', str(FPS), '-i', os.path.join(PANES, 'p-%04d.png')]
chains = []
# the pane: slides in from the right, plays the demo, fades out for the end card
chains.append(
    '[1:v]format=rgba,setpts=PTS+%.3f/TB,fade=t=in:st=%.3f:d=0.7:alpha=1,fade=t=out:st=%.3f:d=0.7:alpha=1[pane]' % (INTRO, INTRO, INTRO + DEMO - 0.7)
)
plate().save(os.path.join(tmp, 'plate.png'))
inputs += ['-loop', '1', '-framerate', str(FPS), '-t', str(TOTAL), '-i', os.path.join(tmp, 'plate.png')]
chains.append('[2:v]format=rgba,fade=t=in:st=%.3f:d=0.7:alpha=1,fade=t=out:st=%.3f:d=0.7:alpha=1[plt]' % (INTRO, INTRO + DEMO - 0.7))
chains.append('[0:v][plt]overlay=x=\'110*pow(1-min(1,max(0,(t-%.2f)/0.9)),3)\':y=0:eval=frame[v00]' % INTRO)
last = 'v00'
chains.append('[%s][pane]overlay=x=\'%d+110*pow(1-min(1,max(0,(t-%.2f)/0.9)),3)\':y=%d:eof_action=pass:eval=frame[v0]' % (last, PX, INTRO, PY))
last = 'v0'
n = 0
for i, (name, layer, a, b, slides) in enumerate(timeline):
    path = os.path.join(tmp, name + '.png')
    layer.save(path)
    inputs += ['-loop', '1', '-framerate', str(FPS), '-t', str(TOTAL), '-i', path]
    idx = i + 3
    fade = 0.4
    chains.append('[%d:v]format=rgba,fade=t=in:st=%.3f:d=%.2f:alpha=1,fade=t=out:st=%.3f:d=%.2f:alpha=1[l%d]' % (idx, a, fade, b - fade, fade, i))
    n += 1
    y = "'34*pow(1-min(1,max(0,(t-%.3f)/0.55)),3)'" % a if slides else "'20*pow(1-min(1,max(0,(t-%.3f)/0.7)),3)'" % a
    chains.append("[%s][l%d]overlay=x=0:y=%s:enable='between(t,%.3f,%.3f)':eval=frame[v%d]" % (last, i, y, a, b, i + 1))
    last = 'v%d' % (i + 1)
graph = ';'.join(chains)
cmd = ['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', graph, '-map', '[%s]' % last, '-t', str(TOTAL),
       '-r', str(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT]
subprocess.run(cmd, check=True)
print('wrote', OUT)
