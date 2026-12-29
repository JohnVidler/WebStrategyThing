#!/usr/bin/env python
"""Synthesise candidate sound effects (hard sci-fi) and a page to choose between them.

    tools/voice/.venv/bin/python tools/voice/sfx.py      (Scripts/python on Windows)

Writes tools/voice/out/sfx/<tag>/synth-N.wav and tools/voice/out/sfx/review.html. Everything here is made from noise,
sines and filters, so it can be released as CC0. To compare sounds from elsewhere, put them in
tools/voice/out/sfx-downloads/<tag>/ and run again: they are listed beside the synthesised ones.

House style: weapons and impacts crack, thud and ring like physical things. No falling "pew" tones.
"""
from __future__ import annotations

import json
import re
import shutil
import zlib
from pathlib import Path
from urllib.parse import quote_plus

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt

SR = 44100
HERE = Path(__file__).resolve().parent
OUT = HERE / "out" / "sfx"
DOWNLOADS = HERE / "out" / "sfx-downloads"
VARIANTS = 3

rng = np.random.default_rng(0)


# --- building blocks ------------------------------------------------------------------

def n(s: float) -> int:
    return max(1, int(s * SR))


def j(x: float, spread: float = 0.15) -> float:
    """x, jittered: what makes the variants differ."""
    return x * float(rng.uniform(1 - spread, 1 + spread))


def t(s: float) -> np.ndarray:
    return np.arange(n(s)) / SR


def white(s: float) -> np.ndarray:
    return rng.standard_normal(n(s))


def filt(x: np.ndarray, kind: str, f, order: int = 2) -> np.ndarray:
    return sosfilt(butter(order, f, kind, fs=SR, output="sos"), x)


def lp(x, f):
    return filt(x, "lowpass", min(f, SR * 0.45))


def hp(x, f):
    return filt(x, "highpass", f)


def bp(x, lo, hi):
    return filt(x, "bandpass", [lo, min(hi, SR * 0.45)])


def decay(x: np.ndarray, tau: float, attack: float = 0.0005) -> np.ndarray:
    a = np.minimum(1, np.arange(x.size) / n(attack))
    return x * a * np.exp(-np.arange(x.size) / (tau * SR))


def swell(x: np.ndarray, rise: float, fall: float) -> np.ndarray:
    e = np.ones(x.size)
    r, f = min(n(rise), x.size), min(n(fall), x.size)
    e[:r] *= np.linspace(0, 1, r)
    e[-f:] *= np.linspace(1, 0, f)
    return x * e


def sine(f, s: float, phase: float = 0) -> np.ndarray:
    return np.sin(2 * np.pi * f * t(s) + phase)


def chirp(f0: float, f1: float, s: float) -> np.ndarray:
    f = f0 * (f1 / f0) ** (t(s) / s)
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def mix(*parts) -> np.ndarray:
    """Each part is (start_seconds, signal, gain); each signal is levelled first, so gains are comparable."""
    out = np.zeros(max(n(at) + x.size if at else x.size for at, x, _ in parts))
    for at, x, g in parts:
        i = n(at) if at else 0
        out[i:i + x.size] += g * x / (np.abs(x).max() or 1)
    return out


def room(x: np.ndarray, size: float = 0.25, wet: float = 0.25, dull: float = 4000) -> np.ndarray:
    ir = lp(decay(white(size), size / 4, 0.004), dull)
    ir /= np.sqrt(np.sum(ir ** 2))
    tail = fftconvolve(x, ir)
    dry = np.pad(x, (0, tail.size - x.size))
    return dry + wet * tail * (np.abs(x).max() / (np.abs(tail).max() or 1))


def drive(x: np.ndarray, amount: float) -> np.ndarray:
    return np.tanh(amount * x / (np.abs(x).max() or 1))


def metal(base: float, s: float, tau: float, partials=(1, 2.76, 5.4, 8.93, 13.3)) -> np.ndarray:
    """Inharmonic ringing: a struck plate or hull."""
    return sum(decay(sine(j(base * p, 0.03), s, rng.uniform(0, 6)), tau / (1 + 0.5 * i)) / (1 + i * 0.6) for i, p in enumerate(partials))


def crackle(s: float, per_second: float, lo: float = 1500, hi: float = 9000) -> np.ndarray:
    x = np.zeros(n(s))
    k = max(1, int(per_second * s))
    x[rng.integers(0, x.size, k)] = rng.uniform(-1, 1, k)
    return bp(x, lo, hi)


def crack(tau: float = 0.012, bright: float = 1200) -> np.ndarray:
    """A supersonic snap: an instant front, a sharp reversal, then torn air."""
    body = decay(bp(white(tau * 8), bright, 7500), tau, 0.00005)
    front = np.zeros(n(0.004))
    w = n(j(0.0007))
    front[:w] = np.linspace(1, -1, w)
    slap = decay(bp(white(tau * 8), 250, 1800), tau * 1.5, 0.0002)
    return drive(mix((0, front, 1.0), (0, body, 0.8), (0, slap, 0.8)), 2.5)


def thump(f: float = 90, tau: float = 0.12, drop: float = 0.5) -> np.ndarray:
    return decay(chirp(f, f * drop, tau * 5), tau, 0.002)


def boom(size: float, dull: float = 900) -> np.ndarray:
    """An explosion: snap, pressure thump, rolling brown body and falling debris."""
    body = decay(lp(white(size * 3), j(dull)), size * 0.6, 0.004)
    rumble = decay(lp(white(size * 3), 140), size, 0.02)
    debris = decay(crackle(size * 2.5, 90, 600, 6000), size * 0.8, 0.08)
    return room(drive(mix((0, crack(0.006), 0.7), (0, thump(j(75), size * 0.35), 1.0), (0, body, 0.9), (0.02, rumble, 0.8), (0.06, debris, 0.3)), 2.0), size, 0.2, 2500)


def servo(f: float, s: float) -> np.ndarray:
    """A small electric motor: a buzzing tone that spins up, with gear noise."""
    f_t = f * np.minimum(1, 0.6 + t(s) / (s * 0.4))
    ph = 2 * np.pi * np.cumsum(f_t) / SR
    whine = sum(np.sin(k * ph) / k for k in (1, 2, 3, 5))
    return swell(lp(whine, f * 8) + 0.25 * bp(white(s), f * 2, f * 7), 0.015, 0.04)


def clunk(f: float = 180) -> np.ndarray:
    return mix((0, decay(bp(white(0.08), 200, 2500), 0.012), 0.8), (0, metal(j(f), 0.25, 0.05), 0.7), (0, thump(f * 0.6, 0.04), 0.8))


def tone(f: float, s: float = 0.07, warm: float = 0.25) -> np.ndarray:
    """A console tone: rounded, short, a touch of second harmonic."""
    return swell(sine(f, s) + warm * sine(f * 2, s), 0.004, s * 0.6)


def seq(freqs, s: float = 0.07, gap: float = 0.02, click: float = 0.15) -> np.ndarray:
    parts = []
    for i, f in enumerate(freqs):
        parts += [(i * (s + gap), tone(f, s), 0.8), (i * (s + gap), decay(hp(white(0.01), 3000), 0.002), click)]
    return mix(*parts)


def beeps(*freqs, s: float = 0.06, gap: float = 0.02, base_var: float = 0.12):
    """A recipe for a console call; the variants shift pitch and spacing together."""
    return lambda v: seq([f * (1, 0.75, 1.33)[v] for f in freqs], j(s), j(gap))


def loop_noise(s: float, shape) -> np.ndarray:
    """Noise with the spectrum `shape(hz)`, exactly periodic over `s` seconds, so it loops without a seam."""
    f = np.fft.rfftfreq(n(s), 1 / SR)
    spec = shape(np.maximum(f, 1.0)) * np.exp(1j * rng.uniform(0, 2 * np.pi, f.size))
    spec[0] = 0
    x = np.fft.irfft(spec, n(s))
    return x / np.abs(x).max()


def band(centre: float, width: float):
    """Spectrum: a soft hump (width in octaves)."""
    return lambda f: np.exp(-0.5 * (np.log2(f / centre) / width) ** 2)


def hum(f: float, s: float, harmonics=(1, 2, 3, 4, 6)) -> np.ndarray:
    """A machine tone that loops: every partial has a whole number of cycles."""
    return sum(sine(round(f * k * s) / s, s, rng.uniform(0, 6)) / k for k in harmonics)


def lfo(s: float, cycles: int, depth: float) -> np.ndarray:
    return 1 - depth * (0.5 + 0.5 * np.sin(2 * np.pi * cycles * t(s) / s + rng.uniform(0, 6)))


# --- weapons and impacts --------------------------------------------------------------

def laser(v):
    """Ionised air snapping shut: a dry crack, a sizzle and a capacitor thud. No pitch sweep."""
    sizzle = decay(hp(crackle(0.25, 2500, 2000, 8000) + 0.05 * white(0.25), 2000), (0.05, 0.03, 0.09)[v])
    x = mix((0, crack(j((0.010, 0.006, 0.018)[v]), (1500, 2500, 900)[v]), 1.0), (0.004, sizzle, 0.35), (0, thump(j(140), 0.03), (0.4, 0.2, 0.7)[v]))
    return room(x, 0.18, 0.18, 6000)


def cannon(v):
    x = mix((0, crack(0.008, 600), 0.8), (0, thump(j((80, 65, 100)[v]), 0.13), 1.0), (0, decay(lp(white(0.6), 1100), 0.08), 0.8), (0.07, clunk(220), 0.12))
    return room(drive(x, 2.2), 0.45, 0.22, 2200)


def missile(v):
    roar = swell(decay(bp(white(1.1), j(200), j((2500, 4000, 1800)[v])), 0.45, 0.06), 0.03, 0.4)
    return room(mix((0, clunk(300), 0.4), (0, crack(0.006), 0.35), (0.02, roar, 1.0), (0.02, thump(60, 0.2), 0.5)), 0.3, 0.15)


def flak(v):
    parts = []
    for i in range((2, 3, 2)[v]):
        parts += [(i * j(0.075), mix((0, crack(0.006, 900), 1.0), (0, thump(j(130), 0.04), 0.7)), 1.0)]
    return room(mix(*parts), 0.3, 0.3, 3500)


def flame(v):
    body = swell(lp(white(0.7), j((900, 1400, 700)[v])) * (1 + 0.5 * lp(white(0.7), 18) * 20), 0.05, 0.3)
    return mix((0, body, 1.0), (0, decay(crackle(0.7, 120), 0.3), 0.25), (0, thump(70, 0.1), 0.3))


def rail_shot(v):
    """The heaviest crack, then the rails ringing."""
    x = mix((0, crack(j(0.022), 500), 1.0), (0, thump(j(55), 0.22, 0.4), 0.9), (0.006, metal(j((640, 420, 900)[v]), 0.7, 0.18), 0.22), (0, decay(crackle(0.5, 900), 0.1), 0.3))
    return room(drive(x, 2.0), 0.8, 0.3, 3000)


def rail_charge(v):
    s = j((1.0, 0.8, 1.3)[v], 0.05)
    whine = chirp(j(90), j(1500), s) + 0.4 * chirp(180, 3000, s)
    rise = (t(s) / s) ** 1.8
    return swell((whine + 0.15 * bp(white(s), 2000, 6000)) * rise * (1 + 0.3 * np.sin(2 * np.pi * np.cumsum(8 + 50 * rise) / SR)), 0.02, 0.02)


def rail_spoil(v):
    return mix((0, decay(chirp(j(900), 70, 0.45), 0.2), 0.6), (0, decay(crackle(0.45, 500), 0.15), 0.8), (0.3, clunk((150, 110, 210)[v]), 0.6))


def ion_shot(v):
    """A discharge, not a beam: a stuttering arc over a low slam."""
    s = 0.4
    arc = bp(white(s), 800, 7000) * (0.3 + (np.sin(2 * np.pi * j((110, 170, 75)[v]) * t(s)) > 0.3))
    return room(mix((0, crack(0.007, 2000), 0.7), (0, decay(arc, 0.11), 0.8), (0, thump(j(95), 0.08), 0.7)), 0.25, 0.2, 6000)


def lob(v):
    tube = decay(bp(white(0.3), 90, j((500, 380, 700)[v])), 0.05)
    return room(mix((0, thump(j(100), 0.1), 1.0), (0, tube, 0.8), (0.01, metal(j(210), 0.35, 0.09), 0.2)), 0.35, 0.2, 1800)


def tesla(v):
    s = (0.45, 0.35, 0.6)[v]
    buzz = np.sign(sine(j(120), s)) * bp(white(s), 1000, 8000)
    return room(mix((0, crack(0.008, 1800), 0.8), (0, decay(buzz, s / 3), 0.7), (0, decay(crackle(s, 900), s / 2.5), 0.9), (0, thump(80, 0.06), 0.4)), 0.2, 0.2, 7000)


def repair_beam(v):
    s = 0.5
    return swell(0.5 * hum(j((220, 310, 180)[v]), s) / 2 + 0.6 * bp(crackle(s, 700), 2500, 9000) * 4 + 0.15 * bp(white(s), 3000, 6000), 0.08, 0.15)


def hit(v):
    return mix((0, crack(0.004, 1500), 0.7), (0, metal(j((900, 1300, 650)[v]), 0.2, 0.035), 0.5), (0, thump(180, 0.02), 0.6))


def hit_building(v):
    x = mix((0, crack(0.006, 700), 0.6), (0, metal(j((230, 320, 170)[v]), 0.6, 0.12), 0.8), (0, thump(75, 0.08), 0.9), (0.02, decay(crackle(0.3, 150, 500, 4000), 0.08), 0.25))
    return room(x, 0.35, 0.2, 2500)


def miss(v):
    return mix((0, decay(lp(white(0.3), j((1800, 1200, 2600)[v])), 0.04), 0.8), (0, thump(110, 0.035), 0.6), (0.02, decay(crackle(0.3, 130, 800, 5000), 0.09), 0.4))


def ricochet(v):
    s = 0.35
    zing = decay(chirp(j((3800, 2900, 4600)[v]), j(1900), s) * (1 + 0.4 * sine(j(45), s)), 0.09)
    return mix((0, crack(0.003, 2500), 0.8), (0.005, zing, 0.3), (0, metal(j(1700), 0.25, 0.05), 0.4))


def shell_hit(v):
    return room(mix((0, crack(0.007), 0.9), (0, thump(j(120), 0.06), 0.9), (0, metal(j((380, 520, 290)[v]), 0.4, 0.08), 0.45), (0.01, decay(crackle(0.3, 250), 0.07), 0.35)), 0.3, 0.18)


def shell_burst(v):
    return boom((0.3, 0.24, 0.4)[v], 1400)


def shield_hit(v):
    s = 0.4
    ring = decay(sine(j((520, 700, 390)[v]), s) * (1 + sine(j(63), s)) + 0.5 * sine(j(1570), s), 0.09)
    return mix((0, crack(0.004, 3000), 0.5), (0, ring, 0.8), (0, decay(crackle(s, 600, 2000, 10000), 0.08), 0.5), (0, thump(90, 0.05), 0.4))


def shield_burst(v):
    s = 0.9
    collapse = decay(chirp(j((900, 1300, 650)[v]), 45, s), 0.3)
    return room(mix((0, crack(0.015), 0.8), (0, collapse, 0.6), (0, decay(crackle(s, 1100), 0.25), 0.8), (0.04, boom(0.3), 0.7)), 0.4, 0.2)


def ion_hit(v):
    s = 0.35
    return mix((0, decay(crackle(s, (1500, 900, 2400)[v]), 0.09), 1.0), (0, decay(sine(j(70), s) * sine(j(830), s), 0.08), 0.5), (0, thump(100, 0.05), 0.5))


def flame_land(v):
    whump = swell(decay(lp(white(0.8), j((600, 900, 450)[v])), 0.22, 0.03), 0.02, 0.2)
    return mix((0, whump, 1.0), (0, thump(65, 0.12), 0.6), (0.05, decay(crackle(0.9, 140), 0.35, 0.05), 0.45))


def smoke(v):
    hiss = swell(bp(white((0.7, 0.5, 1.0)[v]), j(1200), j(7000)), 0.02, 0.4)
    return mix((0, thump(j(150), 0.04), 0.9), (0.09, thump(j(140), 0.04), 0.7), (0.05, hiss, 0.45))


def intercept(v):
    """A short rotary burst and the pop of what it hit."""
    gap = j((0.022, 0.016, 0.03)[v], 0.05)
    parts = [(i * gap, mix((0, crack(0.0025, 1800), 1.0), (0, thump(170, 0.012), 0.4)), j(0.8, 0.2)) for i in range((9, 12, 7)[v])]
    parts.append((gap * 13, crack(0.008, 500), 0.7))
    return room(mix(*parts), 0.2, 0.2, 5000)


def module_break(v):
    x = mix((0, crack(0.006), 0.6), (0, metal(j((480, 350, 640)[v]), 0.5, 0.07, (1, 1.53, 2.31, 3.87, 6.1)), 0.7), (0.03, decay(crackle(0.45, 350), 0.14), 0.7), (0.09, clunk(130), 0.45))
    return room(x, 0.2, 0.15)


def damage_critical(v):
    f = (520, 390, 700)[v]
    return mix((0, seq([f, f * 0.94], 0.11, 0.05), 0.7), (0, decay(crackle(0.45, 200), 0.15), 0.5), (0, metal(150, 0.5, 0.15), 0.35))


# --- deaths, weather, drop and results ------------------------------------------------

def death(size):
    def make(v):
        x = boom(size * (1, 0.8, 1.3)[v], (900, 1500, 600)[v])
        return mix((0, x, 1.0), (0.05, metal(j(260 / (0.5 + size)), size, size * 0.3), 0.15))
    return make


def death_air(v):
    fall = swell(lp(chirp(j(420), 110, 0.8) + 0.8 * white(0.8), 1600), 0.1, 0.05) * (0.7 + 0.3 * sine(j(23), 0.8))
    return mix((0, fall, 0.35), (0.75, boom((0.35, 0.28, 0.45)[v]), 1.0))


def thunder(v):
    s = 3.5
    rolls = sum(np.roll(decay(lp(white(s), j(250)), j(0.6), 0.05), n(rng.uniform(0, 1.2))) for _ in range(5))
    rolls[: n(0.02)] *= np.linspace(0, 1, n(0.02))
    x = mix((0, crack(0.03, 300), (0.9, 0.3, 0.05)[v]), (0, swell(rolls, 0.01, 1.2), 1.0))
    return room(x, 1.2, 0.4, 900)


def drop_fall(v):
    s = 3.0
    ramp = (t(s) / s) ** 1.5 * 0.85 + 0.15
    air = bp(white(s), 150, j((1800, 2600, 1200)[v]))
    low = lp(white(s), 120)
    return swell((air / np.abs(air).max() + 1.2 * low / np.abs(low).max()) * ramp * (1 + 0.15 * sine(j(11), s)), 0.4, 0.05)


def drop_impact(v):
    burn = swell(bp(white(2.2), 80, j((1500, 2200, 900)[v])), 0.15, 1.6)
    return room(mix((0, thump(45, 0.3), 1.0), (0, clunk(90), 0.8), (0, boom(0.3, 500), 0.6), (0.25, burn, 0.55)), 0.6, 0.2, 2000)


def drop_deploy(v):
    hiss = decay(hp(white(0.7), 2500), 0.2, 0.02)
    ramp = mix((0, servo(j((90, 120, 75)[v]), 1.0), 0.5), (1.0, clunk(120), 1.0))
    return room(mix((0, clunk(200), 0.7), (0.04, hiss, 0.4), (0.15, ramp, 0.8)), 0.4, 0.2, 3000)


def drop_ready(v):
    return mix((0, clunk(260), 0.35), (0.08, seq([(523, 784), (440, 660, 880), (660, 660, 990)][v], 0.11, 0.04), 1.0))


def sting(freqs_by_variant, note: float, hold: float):
    """A short brass-like synth figure."""
    def make(v):
        parts = []
        for i, chord in enumerate(freqs_by_variant[v]):
            s = hold if i == len(freqs_by_variant[v]) - 1 else note
            voice = sum(hum(f * d, s, (1, 2, 3, 4, 5, 7)) for f in chord for d in (1, 1.004))
            parts.append((i * note, swell(lp(voice, 2600), 0.03, s * 0.7), 0.8))
            parts.append((i * note, thump(chord[0] / 2, 0.15, 1.0), 0.35))
        return room(mix(*parts), 0.9, 0.3, 3000)
    return make


# --- units and buildings --------------------------------------------------------------

def unit_spawn(v):
    return mix((0, clunk(160), 0.7), (0.05, servo(j((150, 200, 120)[v]), 0.35), 0.6), (0.42, seq([880], 0.06), 0.4))


def unit_stop(v):
    return mix((0, decay(servo(j((110, 140, 85)[v]), 0.3), 0.1), 0.7), (0, decay(bp(white(0.3), 300, 2000), 0.07), 0.4), (0.16, clunk(110), 0.35))


def unit_harvest(v):
    s = 0.4
    teeth = 0.4 + (np.sin(2 * np.pi * j((28, 40, 19)[v]) * t(s)) > 0)
    return swell(bp(white(s), 500, 4500) * teeth + 0.4 * metal(j(700), s, 0.5), 0.03, 0.12) + 0


def unit_deposit(v):
    pour = swell(crackle(0.6, (700, 450, 1000)[v], 400, 3500), 0.05, 0.3)
    return mix((0, pour, 0.8), (0.02, decay(lp(white(0.5), 400), 0.18, 0.05), 0.6), (0.55, clunk(150), 0.6))


def unit_charge(v):
    s = (0.5, 0.4, 0.7)[v]
    return swell(chirp(j(120), j(480), s) + 0.3 * chirp(240, 960, s), 0.04, 0.15) + 0.1 * decay(crackle(s, 200), 0.1)


def unit_charged(v):
    return mix((0, seq([(660, 990), (523, 1047), (784, 988, 1175)][v], 0.08, 0.03), 1.0), (0, clunk(400), 0.15))


def unit_flat(v):
    s = (0.8, 0.6, 1.1)[v]
    return mix((0, swell(lp(chirp(j(380), 50, s) + 0.3 * chirp(760, 100, s), 2000), 0.01, s / 3), 0.9), (s * 0.8, clunk(100), 0.4))


def unit_revived(v):
    s = (0.55, 0.45, 0.75)[v]
    return mix((0, clunk(200), 0.4), (0.06, swell(chirp(j(60), j(420), s), 0.05, 0.1), 0.7), (s + 0.08, seq([880, 1320], 0.05), 0.45))


def unit_supply(v):
    s = 0.35
    return mix((0, clunk(350), 0.5), (0.03, swell(hum(j((140, 200, 110)[v]), s) + bp(crackle(s, 500), 2000, 8000) * 3, 0.05, 0.1), 0.7))


def drone_launch(v):
    s = 0.6
    rise = swell(hum(j((190, 250, 150)[v]), s) * (0.4 + t(s) / s), 0.1, 0.2)
    return mix((0, clunk(420), 0.6), (0, decay(hp(white(0.2), 1500), 0.05), 0.5), (0.05, rise, 0.5))


def drone_dock(v):
    s = 0.4
    return mix((0, swell(hum(j((230, 300, 180)[v]), s) * (1.2 - t(s) / s), 0.05, 0.1), 0.5), (s, clunk(480), 0.8), (s + 0.09, clunk(300), 0.5))


def cpu_offline(v):
    f = (660, 500, 880)[v]
    return mix((0, seq([f, f * 0.75, f * 0.5], 0.09, 0.04), 0.8), (0.1, decay(crackle(0.4, 90), 0.2), 0.5))


def construction_start(v):
    return room(mix((0, clunk(120), 1.0), (0.18, clunk(160), 0.8), (0.2, servo(j((100, 130, 80)[v]), 0.6), 0.5)), 0.3, 0.18)


def construction_loop(v):
    weld = swell(bp(crackle(0.45, 1600), 2000, 10000), 0.01, 0.1)
    return [mix((0, weld, 0.8), (0.45, clunk(260), 0.5)),
            mix((0, clunk(200), 0.8), (0.14, clunk(230), 0.6), (0.28, clunk(190), 0.7)),
            mix((0, servo(j(170), 0.4), 0.6), (0.3, weld, 0.6))][v]


def demolished(v):
    return mix((0, servo(j((90, 70, 110)[v]), 0.7), 0.4), (0.3, clunk(100), 0.8), (0.4, decay(crackle(0.9, 220, 300, 4000), 0.3), 0.6), (0.45, decay(lp(white(0.8), 500), 0.25, 0.04), 0.7))


def silo_fill(v):
    s = 0.6
    return mix((0, swell(lp(white(s), 600) * (0.4 + t(s) / s), 0.1, 0.1), 0.7), (s - 0.05, metal(j((200, 260, 160)[v]), 0.7, 0.25), 0.5))


def charge_pad(v):
    s = 0.7
    pulse = hum(j((100, 75, 140)[v]), s) * np.sin(np.pi * t(s) / s) ** 2
    return pulse + 0.4 * swell(bp(crackle(s, 300), 2000, 9000), 0.1, 0.2)


def radar_ping(v):
    f = (1180, 880, 1560)[v]
    ping = decay(sine(f, 0.5) + 0.3 * sine(f * 2.01, 0.5), 0.09, 0.002)
    return room(mix((0, ping, 1.0), (0, decay(hp(white(0.02), 4000), 0.003), 0.3)), 0.9, 0.3, 4000)


def radar_contact(v):
    f = (1400, 1100, 1750)[v]
    return room(seq([f] * (2, 3, 2)[v], 0.05, 0.06), 0.4, 0.2)


# --- ambience and engines (all loop) --------------------------------------------------

def amb_menu(v):
    """Inside a ship: air handling and a far reactor."""
    s = 8.0
    air = loop_noise(s, band((300, 500, 180)[v], 1.3))
    low = hum((43, 55, 36)[v], s, (1, 2, 3)) * lfo(s, 2, 0.35)
    return mix((0, air, 0.7), (0, low, 0.4), (0, loop_noise(s, band(3000, 0.6)) * lfo(s, 3, 0.7), 0.06))


def amb_wind(v):
    s = 8.0
    gust = loop_noise(s, band((350, 600, 220)[v], 0.8)) * lfo(s, 2, 0.6) * lfo(s, 5, 0.3)
    whistle = loop_noise(s, band((900, 1400, 700)[v], 0.12)) * lfo(s, 3, 0.9)
    return mix((0, gust, 1.0), (0, whistle, 0.15), (0, loop_noise(s, lambda f: 1 / f), 0.3))


def amb_rain(v):
    s = 6.0
    wash = loop_noise(s, band((3500, 2200, 5000)[v], 1.5))
    drops = crackle(s, (900, 500, 1600)[v], 700, 6000)
    return mix((0, wash, 0.6), (0, drops, 0.5), (0, loop_noise(s, band(250, 1)), 0.2))


def distant(s: float, count: int) -> np.ndarray:
    """Muffled far-off fire, wrapped round the end so it loops."""
    x = np.zeros(n(s))
    for _ in range(count):
        e = lp(boom(rng.uniform(0.15, 0.4)), rng.uniform(200, 700))[: x.size]
        x += rng.uniform(0.2, 1) * np.roll(np.pad(e, (0, x.size - e.size)), rng.integers(0, x.size))
    return x / (np.abs(x).max() or 1)


def amb_field(v):
    s = 10.0
    return mix((0, loop_noise(s, band((250, 400, 160)[v], 1.5)) * lfo(s, 2, 0.5), 0.8), (0, loop_noise(s, lambda f: 1 / f), 0.35), (0, distant(s, (2, 4, 1)[v]), 0.2))


def amb_combat(v):
    s = 10.0
    return mix((0, distant(s, (16, 26, 10)[v]), 1.0), (0, loop_noise(s, band(120, 1)), 0.25))


def engine(f, track_hz, air_hz, weight):
    """A loop: motor tone, running gear beating at `track_hz`, and air noise."""
    def make(v):
        s = 3.0
        k = (1, 0.8, 1.25)[v]
        cycles = max(1, round(track_hz * k * s))
        gear = loop_noise(s, band(air_hz * k, 1.0)) * lfo(s, cycles, 0.7)
        motor = hum(f * k, s) * lfo(s, cycles, 0.2)
        return mix((0, motor, 0.6), (0, gear, 0.6), (0, loop_noise(s, band(f * 1.5, 0.7)), weight))
    return make


# --- interface ------------------------------------------------------------------------

def ui_type(v):
    return decay(bp(white(0.03), j((2000, 1500, 3000)[v]), 7000), 0.004)


def relay(v):
    return mix((0, decay(bp(white(0.05), 800, 6000), 0.005), 1.0), (j(0.018), decay(bp(white(0.05), 500, 3000), 0.008), 0.6), (0, metal(j((1900, 1400, 2500)[v]), 0.08, 0.012), 0.3))


def camera_zoom(v):
    return swell(bp(white(0.12), j((700, 1000, 500)[v]), 3500), 0.03, 0.07) * (0.5 + 0.5 * sine(90, 0.12))


def pan_edge(v):
    return mix((0, thump(j((150, 200, 110)[v]), 0.03), 1.0), (0, decay(lp(white(0.1), 900), 0.015), 0.4))


def alarm(v):
    f = (440, 330, 587)[v]
    a = sum(tone(f * m, 0.22, 0.5) for m in (1, 1.006, 1.5))
    return room(mix((0, a, 1.0), (0.3, a, 1.0), (0.6, a, 1.0)), 0.35, 0.2)


def beacon(v):
    f = (740, 587, 988)[v]
    p = decay(sine(f, 0.7) + 0.4 * sine(f * 1.5, 0.7), 0.18, 0.01)
    return room(mix((0, p, 1.0), (0.45, p, 0.7)), 1.0, 0.35, 5000)


def rumble(v):
    s = (2.5, 1.8, 3.5)[v]
    return swell(lp(white(s), j(110)) * (1 + 0.6 * sine(j(5), s)), s * 0.3, s * 0.5)



# tag: (what triggers it, recipe, loops, Freesound search words)
W, I, A, E, D, U, B, S, C = ("Weapons", "Impacts and effects", "Ambience", "Engines", "Drop, deaths, weather and results",
                             "Units", "Buildings", "Interface and status", "Alerts and mission cues")
SOUNDS: dict[str, tuple] = {}


def add(group: str, tag: str, when: str, recipe, search: str, loop: bool = False) -> None:
    SOUNDS[tag] = (group, when, recipe, loop, search)


add(W, "combat.shot.laser", "A laser fires (licensed file exists, absent here)", laser, "electric crack zap impact")
add(W, "combat.shot.cannon", "A cannon fires", cannon, "cannon shot heavy")
add(W, "combat.shot.missile", "A missile launches (licensed file exists, absent here)", missile, "rocket launch whoosh")
add(W, "combat.shot.flak", "Flak fires", flak, "flak anti aircraft burst")
add(W, "combat.shot.flame", "A flamethrower fires", flame, "flamethrower burst")
add(W, "combat.shot.rail", "A railgun fires", rail_shot, "railgun shot crack")
add(W, "combat.shot.ion", "An ion weapon fires", ion_shot, "electric discharge shot")
add(W, "combat.shot.lob", "Artillery lobs a shell", lob, "mortar launch thump")
add(W, "combat.tesla", "A tesla coil discharges", tesla, "tesla coil arc")
add(W, "combat.repair", "A repair beam is running", repair_beam, "welding short")
add(W, "combat.rail_charge", "A railgun starts charging", rail_charge, "capacitor charge up")
add(W, "combat.rail_spoil", "A rail charge is lost", rail_spoil, "power down fizzle")

add(I, "combat.hit", "A unit takes damage", hit, "bullet impact metal")
add(I, "combat.hit_building", "A building takes damage", hit_building, "impact hull metal heavy")
add(I, "combat.miss", "A shell lands on open ground", miss, "bullet impact dirt")
add(I, "combat.ricochet", "A shell glances off", ricochet, "ricochet")
add(I, "combat.shell_hit", "A cannon shell strikes", shell_hit, "shell impact armor")
add(I, "combat.shell_burst", "A lobbed shell bursts", shell_burst, "mortar explosion")
add(I, "combat.shield_hit", "A shield stops a hit", shield_hit, "force field impact")
add(I, "combat.shield_burst", "A shield blows", shield_burst, "force field collapse")
add(I, "combat.ion_hit", "An ion bolt strikes", ion_hit, "electric impact sparks")
add(I, "combat.flame_land", "A fireball lands", flame_land, "fire ignite whoomph")
add(I, "combat.smoke", "A smoke launcher throws", smoke, "smoke grenade launcher")
add(I, "combat.intercept", "Point defence fires", intercept, "gatling burst short")
add(I, "combat.module_break", "A module breaks", module_break, "machine break metal")
add(I, "combat.damage_critical", "Yours is below a quarter health", damage_critical, "damage warning")

add(D, "death.unit", "Any unit is destroyed (the fallback)", death(0.35), "explosion medium")
add(D, "death.unit_small", "A small unit is destroyed", death(0.22), "explosion small")
add(D, "death.unit_large", "A large unit is destroyed", death(0.55), "explosion large")
add(D, "death.unit_air", "A flier is destroyed", death_air, "aircraft crash explosion")
add(D, "death.building", "A building is destroyed", death(0.6), "building explosion")
add(D, "death.building_large", "A large building is destroyed", death(0.95), "huge explosion debris")
add(D, "death.own", "Fallback: one of yours, with no size sound", death(0.3), "explosion")
add(D, "death.enemy", "Fallback: one of theirs, with no size sound", death(0.3), "explosion")
add(D, "ambient.thunder", "Lightning strikes", thunder, "thunder strike")
add(D, "match.start", "The match starts (licensed file exists, absent here)", beeps(392, 523, 784, s=0.1), "game start signal")
add(D, "match.drop_fall", "The drop pod descends (3 s)", drop_fall, "atmospheric entry rumble")
add(D, "match.drop_impact", "The pod sets down the HQ and lifts off", drop_impact, "heavy landing thrusters")
add(D, "match.drop_deploy", "The hatch opens", drop_deploy, "hydraulic door open")
add(D, "match.drop_ready", "Controls unlock", drop_ready, "system ready tone")
add(D, "sting.victory", "You win", sting([[(262,), (330,), (392, 523)], [(196, 294), (262, 392), (330, 523)], [(220,), (277, 330), (440, 554, 659)]], 0.28, 1.6), "victory sting synth")
add(D, "sting.defeat", "You lose", sting([[(220, 262), (196, 233), (147, 175)], [(196,), (185,), (131, 156)], [(175, 208), (117, 139)]], 0.45, 2.0), "defeat sting synth")

add(A, "ambient.menu", "On the menus", amb_menu, "spaceship interior hum loop", True)
add(A, "ambient.battlefield", "In a match", amb_field, "desolate wind ambience loop", True)
add(A, "ambient.combat", "A fight is in view", amb_combat, "distant battle ambience loop", True)
add(A, "ambient.wind", "Wind, louder as it rises", amb_wind, "wind loop", True)
add(A, "ambient.rain", "Rain", amb_rain, "rain loop", True)

add(E, "unit.move_loop", "Any unit moving (the fallback)", engine(70, 14, 600, 0.3), "electric vehicle loop", True)
add(E, "unit.move_loop.ground", "Ground units moving", engine(82, 18, 700, 0.3), "tracked vehicle loop", True)
add(E, "unit.move_loop.air", "Fliers moving", engine(210, 46, 1800, 0.15), "drone rotor loop", True)
add(E, "unit.move_loop.heavy", "Heavy units moving", engine(44, 9, 350, 0.6), "tank engine loop", True)

add(U, "unit.spawn", "A unit leaves the factory", unit_spawn, "robot power on servo")
add(U, "unit.stop", "Your unit comes to rest", unit_stop, "servo stop")
add(U, "unit.harvest", "A harvester takes a load", unit_harvest, "drill grinding short")
add(U, "unit.deposit", "Cargo is dropped off", unit_deposit, "gravel dump")
add(U, "unit.charge", "Starts charging at a pad", unit_charge, "electric charging start")
add(U, "unit.charged", "Fully charged", unit_charged, "charge complete beep")
add(U, "unit.flat", "Out of energy", unit_flat, "power down")
add(U, "unit.revived", "Supplied and restarting", unit_revived, "power up reboot")
add(U, "unit.supply", "Hands energy to another", unit_supply, "electric transfer")
add(U, "unit.drone_launch", "A drone leaves its carrier", drone_launch, "drone takeoff short")
add(U, "unit.drone_dock", "A drone returns", drone_dock, "docking clamp")
add(U, "unit.cpu_offline", "A unit has no working program", cpu_offline, "computer error robot")

add(B, "building.construction_start", "A site is begun", construction_start, "construction metal clank")
add(B, "building.construction_loop", "Builders at work (one-shot, repeated)", construction_loop, "welding construction robot")
add(B, "building.demolished", "A building is demolished", demolished, "demolition metal collapse")
add(B, "building.silo_fill", "Storage passes three quarters", silo_fill, "tank filling clunk")
add(B, "building.charge_pad", "A charging pad is delivering", charge_pad, "electric hum pulse")
add(B, "building.radar_ping", "A radar pulse", radar_ping, "radar ping")
add(B, "building.radar_contact", "The pulse found the enemy", radar_contact, "radar contact beep")
add(B, "building.link_connected", "Two power grids join", lambda v: mix((0, clunk(220), 0.6), (0.06, seq([(330, 495), (392, 587), (262, 523)][v], 0.09), 0.8)), "power connect")
add(B, "building.link_broken", "A power grid splits", lambda v: mix((0, decay(crackle(0.3, 500), 0.08), 0.7), (0.05, seq([(495, 330), (587, 392), (523, 262)][v], 0.09), 0.8)), "power disconnect spark")

add(S, "ui.type", "A key typed in a text field", ui_type, "keyboard key click")
add(S, "ui.minimap_click", "The minimap is pressed", beeps(1500, 2250, s=0.03, gap=0.005), "interface click")
add(S, "ui.designer_run", "A program test is run", beeps(600, 900, 1200, s=0.05), "computer processing beep")
add(S, "ui.design_download", "Designs are saved to a file", beeps(1200, 900, 1200, s=0.045), "data transfer beep")
add(S, "menu.enter", "The main menu appears", lambda v: mix((0, swell(hum((55, 65, 45)[v], 0.9, (1, 2, 3)), 0.3, 0.5), 0.6), (0.3, seq([(440, 660), (392, 587), (330, 495)][v], 0.12, 0.05), 0.7)), "interface startup")
add(S, "camera.pan_edge", "Panning hits the map edge", pan_edge, "soft thud interface")
add(S, "camera.zoom", "A zoom step", camera_zoom, "soft whoosh short")
add(S, "action.hotkey", "An action button is pressed", relay, "relay switch click")
add(S, "produce.queue", "A unit is queued", beeps(700, 1050), "confirm beep")
add(S, "produce.rejected", "It cannot be queued", beeps(260, 220, s=0.1), "denied buzz")

for name, when, call in [("unit", "One unit selected", beeps(1320, s=0.045)), ("units", "Several selected", beeps(1100, 1320, s=0.04, gap=0.01)),
                         ("building", "A building selected", beeps(520, 780)), ("deselect", "Selection cleared", beeps(700, 525, s=0.035)),
                         ("group_assign", "Control group saved", beeps(880, 880, 1320, s=0.04)), ("group_recall", "Control group recalled", beeps(1320, 880, s=0.04))]:
    add(S, f"select.{name}", when, call, "interface select")
for name, when, call in [("move", "Move order", beeps(880, 1175)), ("attack", "Attack order", beeps(440, 440, 622)), ("harvest", "Harvest order", beeps(660, 880, 990)),
                         ("repair", "Repair order", beeps(784, 988)), ("supply", "Supply order", beeps(587, 880)), ("charge", "Charge order", beeps(523, 1047)),
                         ("stop", "Stop order", beeps(622, 415, s=0.07)), ("queue", "A queued order", beeps(988, 988, s=0.035)), ("acknowledge", "Any other order", beeps(940))]:
    add(S, f"order.{name}", when, call, "command acknowledge beep")
for tag, when, call in [("match.pause", "Paused", beeps(660, 440, s=0.1)), ("match.resume", "Resumed", beeps(440, 660, s=0.1)),
                        ("match.player_away", "A player disconnects", beeps(494, 370, 294, s=0.09)), ("match.player_back", "A player reconnects", beeps(294, 370, 494, s=0.09)),
                        ("match.draw_or_over", "A watched match ends", beeps(523, 523, 392, s=0.14)), ("match.forfeit", "You resign", beeps(392, 311, 233, s=0.15)),
                        ("match.spectate", "You start spectating", beeps(587, 784, s=0.08)), ("match.leave", "You leave", beeps(587, 392, s=0.08)),
                        ("match.standings", "Standings appear", beeps(523, 659, 784, s=0.08)), ("lobby.join", "You enter a room", beeps(523, 784, s=0.09)),
                        ("lobby.player_joined", "Someone joins", beeps(659, 988)), ("lobby.player_left", "Someone leaves", beeps(988, 659)),
                        ("lobby.host_changed", "The host changes", beeps(784, 988, 784)), ("lobby.invite_copied", "Invite link copied", beeps(1175, 1568, s=0.04)),
                        ("lobby.ready", "The match can start", beeps(587, 740, 880, s=0.07))]:
    add(S, tag, when, call, "notification chime sci-fi")

add(C, "alert.credits_gained", "Matter arrives (very frequent: keep tiny)", beeps(1760, s=0.025), "tiny blip")
add(C, "alert.enemy_spotted", "An enemy comes into view", beeps(740, 988, 740, 988, s=0.06), "enemy detected alert")
add(C, "alert.score_change", "Your place in the standings changes", beeps(660, 990, s=0.08), "subtle notification")
add(C, "mission.ping", "A mission script marks something", beeps(1480, s=0.14), "ping marker")
add(C, "mission.alarm", "A mission script raises an alarm", alarm, "alarm klaxon sci-fi")
add(C, "mission.beacon", "A beacon or arrival", beacon, "beacon signal")
add(C, "mission.rumble", "A distant rumble", rumble, "distant rumble")


# --- output ---------------------------------------------------------------------------

PAGE = """<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Sound effect candidates</title>
<style>
 body{font:14px system-ui;background:#10141a;color:#d8dee6;margin:0;padding:0 16px 40px}
 header{position:sticky;top:0;background:#10141a;padding:10px 0;border-bottom:1px solid #2b3440;z-index:1}
 button{background:#222b36;color:inherit;border:1px solid #3a4554;border-radius:5px;padding:3px 10px;cursor:pointer}
 button.on{background:#2f6f4f} h2{margin:26px 0 6px}
 .tag{border-top:1px solid #222b36;padding:8px 0;display:grid;grid-template-columns:270px 1fr 220px;gap:10px}
 .tag small{display:block;color:#8b97a5} .c{display:inline-flex;gap:4px;align-items:center;margin:0 14px 4px 0}
 .picked .name{color:#7fd6a4} input[type=text]{background:#161c24;color:inherit;border:1px solid #3a4554;border-radius:4px;width:100%}
 a{color:#8ab4f8}
</style>
<header><b id="count"></b> &nbsp; <button id="stop">Stop all</button> <label><input type="checkbox" id="todo"> only unpicked</label>
 <button id="save">Download picks</button> <span style="color:#8b97a5">Play = once (loops repeat until stopped). Burst = as in a fight.</span></header>
<main></main>
<script>
const DATA = __DATA__;
const KEY = 'wst-sfx-picks';
let picks = {}; try { picks = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
const live = new Set(), timers = new Set();
const stopAll = () => { timers.forEach(clearTimeout); timers.clear(); live.forEach(a => a.pause()); live.clear(); document.querySelectorAll('button.on').forEach(b => b.classList.remove('on')); };
const play = (src, loop, rate = 1) => { const a = new Audio(src); a.loop = loop; a.preservesPitch = false; a.playbackRate = rate; live.add(a); a.onended = () => live.delete(a); a.play(); };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const save = () => { localStorage.setItem(KEY, JSON.stringify(picks)); document.getElementById('count').textContent = DATA.filter(d => picks[d.tag]?.file).length + ' of ' + DATA.length + ' picked'; filter(); };
const filter = () => { const only = document.getElementById('todo').checked; for (const r of document.querySelectorAll('.tag')) { const p = picks[r.dataset.tag]?.file; r.classList.toggle('picked', !!p); r.hidden = only && !!p; } };
const main = document.querySelector('main');
let group = '';
for (const d of DATA) {
  if (d.group !== group) main.append(el('h2', { textContent: group = d.group }));
  const p = picks[d.tag] ||= {};
  const choice = (value, label) => { const r = el('input', { type: 'radio', name: d.tag, checked: p.file === value }); r.onclick = () => { p.file = value; save(); }; return el('label', {}, r, ' ' + label); };
  const cands = el('div');
  for (const file of d.files) {
    const b = el('button', { textContent: '▶' });
    b.onclick = () => { const was = b.classList.contains('on'); stopAll(); if (was) return; play(file, d.loop); if (d.loop) b.classList.add('on'); };
    const burst = el('button', { textContent: 'Burst' });
    burst.onclick = () => { stopAll(); for (let i = 0; i < 12; i++) timers.add(setTimeout(() => play(file, false, 0.9 + Math.random() * 0.2), i * 90 + Math.random() * 80)); };
    cands.append(el('span', { className: 'c' }, b, ...(d.loop ? [] : [burst]), choice(file, file.split('/').pop().replace('.wav', ''))));
  }
  cands.append(el('span', { className: 'c' }, choice('', 'none yet')));
  const note = el('input', { type: 'text', placeholder: 'note', value: p.note || '' });
  note.oninput = () => { p.note = note.value; save(); };
  const row = el('div', { className: 'tag' }, el('div', {}, el('span', { className: 'name', textContent: d.tag }), el('small', { textContent: d.when + (d.loop ? ' (loop)' : '') })), cands,
    el('div', {}, note, el('a', { href: d.search, target: '_blank', rel: 'noopener', textContent: 'Search Freesound (CC0)' })));
  row.dataset.tag = d.tag;
  main.append(row);
}
document.getElementById('stop').onclick = stopAll;
document.getElementById('todo').onchange = filter;
document.getElementById('save').onclick = () => {
  const out = Object.fromEntries(Object.entries(picks).filter(([, p]) => p.file || p.note));
  const a = el('a', { download: 'sfx-picks.json', href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })) });
  a.click();
};
save();
</script></html>
"""


def finish(x: np.ndarray, loop: bool) -> np.ndarray:
    x = x - x.mean()
    if not loop:
        # Trim the silent end and close both ends, so nothing clicks.
        loud = np.nonzero(np.abs(x) > np.abs(x).max() * 0.002)[0]
        x = x[: loud[-1] + 1] if loud.size else x
        k = min(n(0.008), x.size)
        x[-k:] *= np.linspace(1, 0, k)
    return 0.5 * x / np.abs(x).max()


# Sounds taken out of the game (2026-12-29): no hook plays them, so they are not offered for review.
REMOVED = re.compile(
    r"(alert\.(credits_gained|enemy_spotted|score_change)|(lobby|match|order|select|produce|camera|sting)\..*"
    r"|ui\.(design_download|designer_run|minimap_click|type)"
    r"|building\.(link_broken|link_connected|charge_pad|silo_fill|demolished|construction_loop|construction_start)"
    r"|unit\.(revived|charge|charged|deposit|harvest|stop)|ambient\.(rain|wind|combat|battlefield|menu))"
)


def main() -> None:
    global rng
    shutil.rmtree(OUT, ignore_errors=True)
    data = []
    for tag, (group, when, recipe, loop, search) in SOUNDS.items():
        if REMOVED.fullmatch(tag):
            continue
        (OUT / tag).mkdir(parents=True)
        files = []
        for v in range(VARIANTS):
            # Seeded by name, so changing one sound leaves the others as they were.
            rng = np.random.default_rng(zlib.crc32(f"{tag}/{v}".encode()))
            audio = finish(recipe(v), loop)
            assert np.isfinite(audio).all(), tag
            name = f"{getattr(recipe, 'label', 'synth')}-{v + 1}.wav"
            sf.write(OUT / tag / name, audio, SR, subtype="PCM_16")
            files.append(f"{tag}/{name}")
        for extra in sorted((DOWNLOADS / tag).glob("*")) if (DOWNLOADS / tag).is_dir() else []:
            if extra.suffix.lower() in (".wav", ".mp3", ".ogg", ".flac"):
                shutil.copy(extra, OUT / tag / extra.name)
                files.append(f"{tag}/{quote_plus(extra.name).replace('+', '%20')}")
        url = f"https://freesound.org/search/?q={quote_plus(search)}&f=license%3A%22Creative+Commons+0%22"
        data.append({"group": group, "tag": tag, "when": when, "loop": loop, "files": files, "search": url})
    order = [W, I, D, A, E, U, B, S, C]
    data.sort(key=lambda d: order.index(d["group"]))
    (OUT / "review.html").write_text(PAGE.replace("__DATA__", json.dumps(data).replace("<", "\\u003c")), encoding="utf-8")
    print(f"{len(data)} tags, {sum(len(d['files']) for d in data)} files -> {OUT / 'review.html'}")


if __name__ == "__main__":
    main()
