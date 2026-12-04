#!/usr/bin/env python3
"""The film's music, version five: a calm, confident tech bed. A half-time groove, long bass notes, an unhurried synth line.

The drive comes from the groove, not from brightness: a firm kick on every beat, a rolling bass in sixteenths, a
sixteenth-note synth line whose filter opens over the film, and everything but the kick ducking on each beat (the
"pump"). Nothing is sharp or hissy: the synth is a low-passed saw kept below about 4 kHz, the only noise is a
low-passed burst in the snare, and the top is rolled off. 125 BPM, 22 bars, a bar line under every change of scene
(tools/make-video.py). Original, synthesised, nothing sampled.

    python3 tools/make-music-drive.py <out.wav>
"""
import re
import subprocess
import sys
import wave

import numpy as np

SR = 44100
BPM = 125
BEAT = 60 / BPM
BAR = 4 * BEAT  # 1.92 s
EIGHTH = BEAT / 2
SIXTEENTH = BEAT / 4
BARS = 22
TOTAL = BARS * BAR  # 42.24 s
N = int(SR * TOTAL)
rng = np.random.default_rng(5)

SCENE_BARS = [2, 5, 7, 9, 11, 14, 17, 20]
CLOSE = 20

def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)

def bus():
    return np.zeros((2, N))

def place(b, start, sig, pan=0.0, gain=1.0):
    i = int(round(start * SR))
    if i >= N or i + len(sig) <= 0:
        return
    j = min(N, i + len(sig))
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    seg = sig[: j - i] * gain
    b[0, i:j] += seg * l
    b[1, i:j] += seg * r

def smooth(x, k):
    return np.convolve(x, np.hanning(k) / np.hanning(k).sum(), mode='same')

def lowpass(x, fc, order=4):
    spec = np.fft.rfft(x, axis=-1)
    f = np.fft.rfftfreq(x.shape[-1], 1 / SR)
    return np.fft.irfft(spec / np.sqrt(1 + (f / fc) ** (2 * order)), x.shape[-1], axis=-1)

# ------------------------------------------------------------------ harmony: C major, bright and open
CHORDS = [
    dict(pad=[48, 55, 64, 71, 74], root=36, pool=[60, 64, 67, 71, 74, 76]),  # Cmaj9
    dict(pad=[43, 50, 59, 64, 69], root=31, pool=[59, 62, 64, 67, 69, 71]),  # G6/9
    dict(pad=[45, 52, 60, 67, 71], root=33, pool=[60, 64, 67, 69, 71, 72]),  # Am9
    dict(pad=[41, 48, 57, 64, 67], root=29, pool=[60, 64, 65, 67, 69, 72]),  # Fmaj9
]
def chord_at(bar):
    return CHORDS[((bar - 2) // 2) % 4]
def bar_t(b):
    return b * BAR

# ------------------------------------------------------------------ the sounds
def kick():
    """Firm and round: a fast fall from a mid thump to a low body, no beater click."""
    tt = np.arange(int(0.45 * SR)) / SR
    freq = 46 + 120 * np.exp(-tt / 0.035)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-tt / 0.17)
    return body * (1 - np.exp(-tt / 0.0022))

def bass_note(m, dur=0.19):
    """A low saw that closes as it plays: the low note, with its upper harmonics falling away fast."""
    f = hz(m)
    tt = np.arange(int((dur + 0.07) * SR)) / SR
    env = (1 - np.exp(-tt / 0.004)) * np.exp(-np.clip(tt - dur * 0.6, 0, None) / 0.04)
    w = np.sin(2 * np.pi * f * tt)
    for h in range(2, 6):
        w = w + np.sin(2 * np.pi * f * h * tt + h) / h ** 1.1 * np.exp(-tt * (11 + 8 * h))
    return w * env

def lead(m, cutoff, dur=0.21):
    """The synth line: two slightly detuned saws through a low-pass whose cutoff is given, so its brightness is under
    control. Harmonics above the cutoff are weighted away and nothing above 4 kHz is generated."""
    f = hz(m)
    tt = np.arange(int((dur + 0.14) * SR)) / SR
    out = np.zeros_like(tt)
    for det in (0.9985, 1.0015):
        for h in range(1, 14):
            fh = f * det * h
            if fh > 4000:
                break
            out += np.sin(2 * np.pi * fh * tt + h * 0.7) / h / (1 + (fh / cutoff) ** 4)
    return out * (1 - np.exp(-tt / 0.003)) * np.exp(-tt / (dur * 0.5)) * 0.5

def snare():
    """A body at 190 Hz and a short burst of low-passed noise: it cracks without hissing."""
    n = int(0.22 * SR)
    tt = np.arange(n) / SR
    body = np.sin(2 * np.pi * (190 + 70 * np.exp(-tt / 0.02)) * tt) * np.exp(-tt / 0.07)
    noise = smooth(rng.standard_normal(n), 18) * np.exp(-tt / 0.07) * 2.2
    return (body + noise) * (1 - np.exp(-tt / 0.001))

def celesta(m):
    f = hz(m)
    tt = np.arange(int(3.2 * SR)) / SR
    out = np.zeros_like(tt)
    for h, a, tau in ((1, 1.0, 1.8), (2, 0.30, 1.0), (3, 0.10, 0.6)):
        out += a * np.exp(-tt / tau) * 0.5 * (np.sin(2 * np.pi * f * h * tt) + np.sin(2 * np.pi * f * h * 1.0005 * tt + 1.1))
    return out * (1 - np.exp(-tt / 0.006))

def boom(seconds=1.2):
    tt = np.arange(int(seconds * SR)) / SR
    return np.sin(2 * np.pi * np.cumsum(36 + 44 * np.exp(-tt / 0.2)) / SR) * np.exp(-tt / (seconds * 0.4)) * (1 - np.exp(-tt / 0.01))

def sweep(seconds):
    """Rising into a scene: a pitched sweep and a little low-passed air, getting louder."""
    n = int(seconds * SR)
    tt = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(160 * (1500 / 160) ** (tt / seconds)) / SR
    air = smooth(rng.standard_normal(n), 22)
    return (np.sin(ph) + 0.35 * np.sin(2 * ph) + 0.8 * air) * (tt / seconds) ** 2.0

def pad_voice(f, dur, attack, release):
    """One note of the pad: three voices a few cents apart, each drifting slowly, only the first four harmonics."""
    n = int((dur + release) * SR)
    tt = np.arange(n) / SR
    env = np.sin(np.clip(tt / attack, 0, 1) * np.pi / 2) ** 2 * np.sin(np.clip((dur + release - tt) / release, 0, 1) * np.pi / 2) ** 2
    left = np.zeros(n)
    right = np.zeros(n)
    for cents, side in ((-8, 0.0), (0, 0.5), (9, 1.0)):
        rate = rng.uniform(0.10, 0.22)
        ph0 = rng.uniform(0, 6.28)
        fr = f * 2 ** (cents / 1200)
        ph = 2 * np.pi * fr * (tt + (0.0014 / (2 * np.pi * rate)) * (1 - np.cos(2 * np.pi * rate * tt + ph0)))
        w = sum(np.sin(h * ph + rng.uniform(0, 6.28)) / h ** 1.7 for h in range(1, 5))
        left += w * (1 - side)
        right += w * side
    return left * env, right * env

# ------------------------------------------------------------------ the arrangement
pad = bus()
bassb = bus()
kicks = bus()
leadb = bus()
snares = bus()
fx = bus()
bells = bus()

first = True
for bar in range(2, CLOSE + 1, 2):
    ch = chord_at(bar) if bar < CLOSE else CHORDS[0]
    s = 0.0 if first else bar_t(bar)
    dur = (2 * BAR + bar_t(bar)) if first else (2 * BAR if bar < CLOSE else TOTAL - bar_t(bar) - 3.0)
    attack = 3.0 if first else 0.9
    release = 3.2 if bar >= CLOSE else 1.0
    for m in ch['pad']:
        l, r = pad_voice(hz(m), dur, attack, release)
        i = int(s * SR)
        j = min(N, i + len(l))
        pad[0, i:j] += l[: j - i] * 0.040
        pad[1, i:j] += r[: j - i] * 0.040
    first = False

# where the filter of the synth line is at each moment: closed at first, wide open at the fullest part
def cutoff_at(t):
    return float(np.interp(t, [3.84, 12, 24, 33, 40], [800, 1250, 1900, 2100, 1300]))

# Half-time: the groove is felt at half the speed of the grid. A firm kick on one and three, the snare on three only, a long
# bass note on the bar and a short fifth after it. Nothing rushes, and nothing is left out just before a change of scene.
for bar in range(2, CLOSE):
    ch = chord_at(bar)
    for beat in (0, 2):
        place(kicks, bar_t(bar) + beat * BEAT, kick(), 0.0, 0.85)
    place(bassb, bar_t(bar), bass_note(ch['root'] + 12, 0.78), 0.0, 0.42)
    if bar >= 4:
        place(bassb, bar_t(bar) + 2.5 * BEAT, bass_note(ch['root'] + 19, 0.36), 0.0, 0.30)

# the snare, on the third beat, from the seventh bar
for bar in range(7, CLOSE):
    place(snares, bar_t(bar) + 2 * BEAT, snare(), 0.0, 0.26)

# the synth line: eighth notes with two rests in the bar, so it breathes
SEQ = [0, 1, 2, 3, 2, 1, 0, 1]
for bar in range(3, CLOSE):
    ch = chord_at(bar)
    for k in (0, 1, 2, 4, 5, 6):
        t_ = bar_t(bar) + k * EIGHTH
        idx = SEQ[k % 8] % len(ch['pool'])
        octave = 12 if (k == 6 and bar >= 9) else 0
        accent = 1.0 if k in (0, 4) else 0.66
        place(leadb, t_, lead(ch['pool'][idx] + octave, cutoff_at(t_)), -0.3 if k % 2 == 0 else 0.3, 0.40 * accent)
    # one long bell note a bar, from the chord's top: the line the ear follows
    top = ch['pool'][(bar * 2) % len(ch['pool'])] + 12
    place(bells, bar_t(bar) + 2 * BEAT, celesta(top), 0.35 if bar % 2 == 0 else -0.35, 0.065)

# into each scene: a rising sweep and a roll of snares over the last two beats, then the hit on the bar line
BELL_NOTES = {2: 83, 5: 86, 7: 88, 9: 90, 11: 91, 14: 93, 17: 91, 20: 95}
for bar in SCENE_BARS:
    t0 = bar_t(bar)
    place(kicks, t0, kick(), 0.0, 0.95)
    place(fx, t0, boom(1.4 if bar != CLOSE else 2.6), 0.0, 0.40)
    place(bells, t0, celesta(BELL_NOTES[bar]), -0.3 if bar % 2 == 0 else 0.3, 0.12)
    if bar not in (2, CLOSE):
        place(fx, t0 - 2 * BEAT, sweep(2 * BEAT), 0.0, 0.07)
# the intro: a low swell and a rising sweep into the first downbeat
intro = bar_t(2)
tt = np.arange(int(intro * SR)) / SR
place(fx, 0.0, np.sin(2 * np.pi * hz(36) * tt) * (tt / intro) ** 2, 0.0, 0.34)
place(fx, intro - 2 * BEAT, sweep(2 * BEAT), 0.0, 0.12)
# the close: one long low note
place(bassb, bar_t(CLOSE), bass_note(36, 2.4), 0.0, 0.45)

# ------------------------------------------------------------------ the pump, the room and the mix
def pump_curve():
    """With each kick, whatever is under it ducks a little and comes back: a slow breath, not a gasp."""
    tt = np.arange(N) / SR
    on = ((tt >= bar_t(2)) & (tt < bar_t(CLOSE))).astype(float)
    duck = 1 - 0.42 * np.exp(-(tt % (2 * BEAT)) / 0.30)
    return 1 - on * (1 - duck)

pump = pump_curve()
pad = pad * pump
leadb = leadb * pump

def echo(b, delay, gains):
    out = b.copy()
    for g, mult in gains:
        d = int(delay * mult * SR)
        out[0, d:] += b[1, : N - d] * g
        out[1, d:] += b[0, : N - d] * g
    return out

def reverb(b, seconds=1.8, decay=0.40):
    n = int(seconds * SR)
    tt = np.arange(n) / SR
    size = 1 << int(np.ceil(np.log2(N + n)))
    out = np.zeros_like(b)
    for ch in range(2):
        ir = smooth(rng.standard_normal(n), 80) * np.exp(-tt / decay)
        gap = int(0.02 * SR)
        ir = np.concatenate([np.zeros(gap), ir[: n - gap]])
        ir /= np.sqrt((ir ** 2).sum())
        out[ch] = np.fft.irfft(np.fft.rfft(b[ch], size) * np.fft.rfft(ir, size), size)[:N]
    return lowpass(out, 3500)

leadb = echo(leadb, 0.75 * BEAT, [(0.34, 1), (0.14, 2)])
pad = np.tanh(pad * 1.4) / 1.4
mix = pad + bassb + kicks + leadb + snares + fx + bells
mix += reverb(pad) * 0.5 + reverb(leadb) * 0.40 + reverb(snares) * 0.25 + reverb(bells) * 0.9

# nothing bright: rolled off above 7 kHz, and a little glue
mix = lowpass(mix, 7000)
mix = np.tanh(mix * 1.25) / np.tanh(1.25)

# a lift as the film fills, and a settle at the close
tt = np.arange(N) / SR
mix *= np.interp(tt, [0, 3.84, 10, 24, 33, 38.4, TOTAL], [0.55, 0.80, 0.92, 1.0, 1.0, 0.90, 0.78])
mix *= np.sin(np.clip(tt / 0.5, 0, 1) * np.pi / 2) ** 2 * np.sin(np.clip((TOTAL - tt) / 2.2, 0, 1) * np.pi / 2) ** 2

def write(path, x):
    pcm = (np.clip(x.T, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())

# to -18 LUFS: present but calm
mix = mix / np.abs(mix).max() * 0.5
write(sys.argv[1], mix)
for _ in range(2):
    out = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', sys.argv[1], '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    lufs = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', out)[-1])
    mix = mix * 10 ** ((-18.0 - lufs) / 20)
    mix = np.tanh(mix * 1.05) / np.tanh(1.05) if np.abs(mix).max() > 0.92 else mix
    write(sys.argv[1], mix)
print('wrote', sys.argv[1], '%.2f s, %d bars at %d BPM' % (TOTAL, BARS, BPM))
