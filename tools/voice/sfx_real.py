#!/usr/bin/env python
"""Candidate sound effects built from real recordings, for the review page of sfx.py.

    tools/voice/.venv/bin/python tools/voice/sfx_real.py

The recordings are from the Red Library collections on the Internet Archive (USC Cinema / Sunset Editorial), published
there as CC0. Only the files a recipe names are fetched, once, into tools/voice/out/sfx-sources/. Each take cuts one
event (or a steady stretch, for loops) out of a recording, cleans the hiss, and layers it. Tags with no recipe here keep
their synthesised takes from sfx.py.
"""
from __future__ import annotations

import json
import urllib.parse
import urllib.request

import numpy as np
import soundfile as sf
from scipy.ndimage import uniform_filter1d
from scipy.signal import istft, resample_poly, stft

import sfx
from sfx import SR, bp, crackle, decay, hp, lp, mix, n, room, thump

CACHE = sfx.HERE / "out" / "sfx-sources"
AGENT = {"User-Agent": "sfx-candidate-fetch/0.1"}


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=180) as r:
        return r.read()


_loaded: dict[str, np.ndarray] = {}
_listing: dict[str, list[str]] = {}
used: set[str] = set()


def load(ref: str) -> np.ndarray:
    """`Library/R12-36`: the recording of that library whose name starts so, cleaned of hiss."""
    used.add(ref)
    if ref in _loaded:
        return _loaded[ref]
    lib, code = ref.split("/")
    item = f"Red_Library_{lib}"
    path = CACHE / f"{lib}-{code}.mp3"
    if not path.exists():
        if item not in _listing:
            meta = json.loads(fetch(f"https://archive.org/metadata/{item}"))
            assert "publicdomain/zero" in meta["metadata"].get("licenseurl", ""), f"{item} is not marked CC0"
            _listing[item] = [f["name"] for f in meta["files"] if f["name"].lower().endswith(".mp3")]
        name = next(x for x in _listing[item] if x.startswith(code))
        print("  fetching", name)
        CACHE.mkdir(parents=True, exist_ok=True)
        path.write_bytes(fetch(f"https://archive.org/download/{item}/{urllib.parse.quote(name)}"))
    x, rate = sf.read(path, dtype="float32", always_2d=True)
    x = x.mean(axis=1)[: rate * 150]
    if rate != SR:
        x = resample_poly(x, SR, rate)
    _loaded[ref] = out = denoise(x)
    return out


def denoise(x: np.ndarray) -> np.ndarray:
    """A gentle spectral gate: what sits at the level of the quietest moments is turned down."""
    _, _, z = stft(x, SR, nperseg=1024)
    mag = np.abs(z)
    floor = np.percentile(mag, 8, axis=1, keepdims=True)
    gain = np.clip((mag - 1.8 * floor) / (mag + 1e-9), 0.08, 1)
    gain = uniform_filter1d(gain, 3, axis=1)
    _, y = istft(z * gain, SR, nperseg=1024)
    return y[: x.size]


def envelope(x: np.ndarray, ms: float = 8) -> np.ndarray:
    return np.sqrt(uniform_filter1d(x.astype(np.float64) ** 2, n(ms / 1000)).clip(0))


_onsets: dict[str, list[int]] = {}


def onsets(ref: str) -> list[int]:
    """Where the sharp, loud events of a recording begin, best first."""
    if ref in _onsets:
        return _onsets[ref]
    x = load(ref)
    env = envelope(x)
    step = n(0.01)
    e = env[::step]
    found = []
    last = -100
    for i in range(3, e.size):
        before = e[max(0, i - 12): i - 1].mean() if i > 1 else 0
        if e[i] > 0.12 * e.max() and e[i] > 2.5 * before and i - last > 25:
            peak = e[i: i + 8].max()
            found.append((peak * (peak / (before + 0.01 * e.max())) ** 0.5, max(0, i * step - n(0.02))))
            last = i
    if not found:
        found = [(1.0, max(0, int(np.argmax(env)) - n(0.02)))]
    starts = []
    for _, at in sorted(found, reverse=True):
        # Begin at the front of the attack, not somewhere before it.
        seg = np.abs(x[at: at + n(0.12)])
        starts.append(at + max(0, int(np.argmax(seg > 0.25 * seg.max())) - n(0.002)))
    _onsets[ref] = starts
    return starts


def shot(ref: str, v: int, length: float, rate: float = 1.0, fade: float = 0.6, skip: int = 0) -> np.ndarray:
    """One event out of a recording. `rate` above 1 plays it faster and higher; `fade` is the share that dies away."""
    x = load(ref)
    starts = onsets(ref)
    at = starts[(v + skip) % len(starts)]
    piece = x[at: at + n(length * rate)]
    if rate != 1.0:
        piece = resample_poly(piece, 100, max(1, round(rate * 100)))
    piece = piece.copy()
    k = max(1, int(piece.size * fade))
    piece[-k:] *= np.linspace(1, 0, k) ** 2
    piece[: min(n(0.001), piece.size)] *= np.linspace(0, 1, min(n(0.001), piece.size))
    return piece


def stretch(ref: str, v: int, length: float, rate: float = 1.0) -> np.ndarray:
    """A passage with something going on in it: the v-th of the steadiest stretches."""
    x = load(ref)
    want = min(n(length * rate), x.size - 1)
    e = envelope(x, 50)[:: n(0.1)]
    w = max(1, want // n(0.1))
    scored = []
    for i in range(0, max(1, e.size - w), 3):
        part = e[i: i + w]
        scored.append((part.mean() / (part.std() + 0.15 * e.max()), i))
    picks: list[int] = []
    for _, i in sorted(scored, reverse=True):
        if all(abs(i - p) > w for p in picks):
            picks.append(i)
        if len(picks) == 3:
            break
    at = min(picks[v % len(picks)] * n(0.1), x.size - want)
    piece = x[at: at + want]
    return resample_poly(piece, 100, max(1, round(rate * 100))) if rate != 1.0 else piece.copy()


def loop(ref: str, v: int, length: float, rate: float = 1.0) -> np.ndarray:
    """A stretch whose end is crossfaded into its start, so it repeats without a seam."""
    over = 0.6
    x = stretch(ref, v, length + over, rate)
    k = min(n(over), x.size // 3)
    fade = np.linspace(0, np.pi / 2, k)
    body = x[:-k].copy()
    body[:k] = x[:k] * np.sin(fade) + x[-k:] * np.cos(fade)
    return body


def swelled(x: np.ndarray, rise: float = 0.02, fall: float = 0.2) -> np.ndarray:
    return sfx.swell(x, rise, fall)


def real(tag: str, *sources: str):
    """Registers the recipe for a tag that already exists in sfx.py."""
    def register(make):
        def recipe(v):
            return make(v)
        recipe.label = "real"
        group, when, _, looped, search = sfx.SOUNDS[tag]
        sfx.SOUNDS[tag] = (group, when + ". From: " + ", ".join(sources), recipe, looped, search)
        return make
    return register


WHIP, WHIP2 = "Weapons_Misc/R21-43", "Weapons_Misc/R24-10"
SWEET = "Impacts/R29-27"
METAL = "Impacts/R19-29"
HOWITZER, HOWITZER2, CANNON75, BUNKER = "Guns_Artillery/R12-36", "Guns_Artillery/R12-07", "Guns_Artillery/R12-37", "Guns_Artillery/R12-12"
AUTOCANNON = "Guns_Artillery/R12-33"
BOOM_S, BOOM_D, BOOM_B, BOOM_H = "Explosions/R09-49", "Explosions/R09-50", "Explosions/R30-06", "Explosions/R09-52"
BOOM_M, BOOM_W, BOOMS = "Explosions/R29-33", "Explosions/R09-48", "Explosions/R28-38"
HUM = "Sci-Fi/R21-41"
LATCH, TAPE, OFFICE = "Machines_2/R18-26", "Machines_2/R19-49", "Machines_2/R17-02"
TOOL, VARI, RATCHET = "Tools/R18-20", "Machines_2/R21-36", "Tools/R18-01"
STAKES = "Tools/R28-41"


def arc(length: float, density: float) -> np.ndarray:
    """Electricity: there is no recording of an arc, so this one layer is made."""
    return decay(crackle(length, density, 1500, 9000), length / 3)


# --- weapons --------------------------------------------------------------------------

@real("combat.shot.laser", WHIP, WHIP2, SWEET)
def _(v):
    crack = shot((WHIP, WHIP2, WHIP)[v], v, 0.3, (1.5, 1.3, 1.1)[v])
    return room(mix((0, hp(crack, 400), 1.0), (0, shot(SWEET, v, 0.15), 0.35), (0.004, arc(0.18, 1800), 0.18), (0, thump(130, 0.035), 0.35)), 0.2, 0.15, 6000)


@real("combat.shot.cannon", CANNON75, HOWITZER)
def _(v):
    return mix((0, shot((CANNON75, HOWITZER, BUNKER)[v], v, 1.1, 1.1), 1.0), (0, thump(70, 0.12), 0.45), (0, shot(SWEET, v, 0.12), 0.3))


@real("combat.shot.missile", "Aircraft_Misc/R19-38", "Air_Industry/R28-07")
def _(v):
    whoosh = stretch("Aircraft_Misc/R19-38" if v < 2 else "Air_Industry/R28-07", v, 1.2, 1.3)
    return mix((0, shot(METAL, v, 0.25, 1.6), 0.4), (0.02, swelled(whoosh, 0.03, 0.6), 1.0), (0.02, thump(60, 0.18), 0.45))


@real("combat.shot.flak", AUTOCANNON, CANNON75)
def _(v):
    one = shot((AUTOCANNON, CANNON75, HOWITZER2)[v], v, 0.3, 1.5)
    return room(mix((0, one, 1.0), (0.085, shot(AUTOCANNON, v + 1, 0.3, 1.6), 0.85), (0.17, shot(AUTOCANNON, v + 2, 0.35, 1.45), 0.7)), 0.25, 0.15)


@real("combat.shot.flame", "Fire/R09-57", "Air_Industry/R17-01")
def _(v):
    fire = stretch(("Fire/R09-57", "Fire/R09-60", "Fire/R09-72")[v], v, 0.9)
    return mix((0, swelled(fire, 0.04, 0.35), 1.0), (0, swelled(stretch("Air_Industry/R17-01", v, 0.6), 0.02, 0.35), 0.45), (0, thump(65, 0.1), 0.25))


@real("combat.shot.rail", HOWITZER, WHIP, METAL)
def _(v):
    x = mix((0, hp(shot(WHIP, v, 0.25, (0.9, 1.1, 0.75)[v]), 300), 0.9), (0, shot((HOWITZER, BUNKER, HOWITZER2)[v], v, 1.6, 0.85), 1.0),
            (0, thump(48, 0.25, 0.4), 0.6), (0.01, shot(METAL, v, 0.8, 0.7), 0.25), (0.003, arc(0.3, 900), 0.12))
    return room(x, 0.6, 0.18, 3500)


@real("combat.shot.ion", WHIP2, HUM)
def _(v):
    buzz = decay(stretch(HUM, v, 0.45, (1.8, 2.4, 1.3)[v]), 0.13)
    return room(mix((0, shot(WHIP2, v, 0.2, 1.7), 0.7), (0, hp(buzz, 300), 0.6), (0, arc(0.4, 2200), 0.6), (0, thump(90, 0.07), 0.6)), 0.2, 0.15, 7000)


@real("combat.shot.lob", HOWITZER2, "Impacts/R28-55")
def _(v):
    return mix((0, lp(shot((HOWITZER2, CANNON75, BUNKER)[v], v, 0.7, 0.8), 1800), 1.0), (0, shot("Impacts/R28-55", v, 0.3, 0.8), 0.7), (0, thump(90, 0.09), 0.4))


@real("combat.tesla", HUM, WHIP)
def _(v):
    buzz = swelled(stretch(HUM, v, (0.5, 0.4, 0.65)[v], 2.0), 0.005, 0.2)
    return mix((0, shot(WHIP, v, 0.2, 1.4), 0.6), (0, buzz, 0.7), (0, arc(buzz.size / SR, 1400), 0.9), (0.09, shot(WHIP2, v, 0.12, 2.0), 0.3), (0, thump(80, 0.06), 0.3))


@real("combat.repair", TOOL, "Air_Industry/R30-15")
def _(v):
    torch = stretch("Air_Industry/R30-15", v, 0.55)
    return swelled(mix((0, hp(torch, 600), 0.7), (0, arc(0.55, 500), 0.4), (0, stretch(TOOL, v, 0.5), 0.3)), 0.05, 0.15)


@real("combat.rail_charge", VARI, "Aircraft_Misc/R02-33")
def _(v):
    s = (1.0, 0.8, 1.3)[v]
    src = stretch(VARI, v, s * 1.6)
    # Read the motor faster and faster: it winds up.
    speed = np.linspace(0.6, 2.4, n(s))
    idx = np.cumsum(speed)
    wound = np.interp(idx % (src.size - 1), np.arange(src.size), src)
    ramp = np.linspace(0, 1, wound.size) ** 1.5
    return swelled(mix((0, wound * ramp, 1.0), (0, sfx.chirp(80, 1200, s) * ramp ** 2, 0.25)), 0.02, 0.02)


@real("combat.rail_spoil", "Sci-Fi/R20-48", LATCH)
def _(v):
    stop = stretch("Sci-Fi/R20-48", v, 0.6, (1.8, 2.4, 1.4)[v])
    return mix((0, swelled(stop, 0.005, 0.3), 0.8), (0, arc(0.4, 400), 0.5), (0.35, shot(LATCH, v, 0.25, 0.7), 0.8))


# --- impacts and effects ----------------------------------------------------------------

@real("combat.hit", SWEET, METAL)
def _(v):
    return mix((0, shot(SWEET, v, 0.2, 1.3), 1.0), (0, hp(shot(METAL, v, 0.18, 1.8), 500), 0.45))


@real("combat.hit_building", METAL, "Impacts/R28-55")
def _(v):
    return mix((0, shot(METAL, v, 0.7, 0.8), 1.0), (0, shot("Impacts/R28-55", v, 0.3, 0.7), 0.7), (0, shot(SWEET, v, 0.15), 0.4))


@real("combat.miss", "Impacts/R28-56", BOOM_D)
def _(v):
    return mix((0, shot("Impacts/R28-56", v, 0.4, 1.2), 1.0), (0.02, hp(shot(BOOM_D, v, 0.45, 1.6, skip=2), 400), 0.35))


@real("combat.ricochet", WHIP, METAL)
def _(v):
    zing = decay(sfx.chirp((3600, 2800, 4400)[v], 1700, 0.3) * (1 + 0.5 * sfx.sine(47, 0.3)), 0.07)
    return mix((0, shot(WHIP, v + 1, 0.2, 1.8), 0.9), (0, hp(shot(METAL, v, 0.2, 2.2), 1000), 0.5), (0.01, zing, 0.2))


@real("combat.shell_hit", BOOM_S, METAL)
def _(v):
    return mix((0, shot(BOOM_S, v, 0.7, 1.3), 1.0), (0, shot(METAL, v, 0.5, 1.1), 0.55), (0, shot(SWEET, v, 0.15), 0.4))


@real("combat.shell_burst", BOOM_D, BOOM_B)
def _(v):
    return mix((0, shot((BOOM_D, BOOM_B, BOOM_S)[v], v, 1.3, 1.1), 1.0), (0, thump(60, 0.15), 0.4))


@real("combat.shield_hit", WHIP2, HUM)
def _(v):
    ring = decay(stretch(HUM, v, 0.45, (3.0, 3.8, 2.4)[v]), 0.1)
    return mix((0, shot(WHIP2, v, 0.15, 1.6), 0.5), (0, ring, 0.8), (0, arc(0.35, 900), 0.4), (0, thump(85, 0.05), 0.6))


@real("combat.shield_burst", "Crashes/R28-09", BOOM_S, HUM)
def _(v):
    glass = shot("Crashes/R28-09", v, 1.0, (1.1, 1.4, 0.85)[v])
    dying = decay(stretch("Sci-Fi/R20-48", v, 0.9, 1.6), 0.3)
    return mix((0, shot(BOOM_S, v, 0.6, 1.2), 0.8), (0, hp(glass, 800), 0.5), (0, dying, 0.55), (0, arc(0.7, 900), 0.45))


@real("combat.ion_hit", HUM, WHIP2)
def _(v):
    return mix((0, shot(WHIP2, v + 1, 0.15, 2.0), 0.6), (0, decay(stretch(HUM, v, 0.35, 2.6), 0.08), 0.6), (0, arc(0.35, (1600, 900, 2600)[v]), 0.9), (0, thump(100, 0.05), 0.5))


@real("combat.flame_land", "Fire/R28-08", "Fire/R09-58")
def _(v):
    whump = swelled(stretch(("Fire/R28-08", "Fire/R09-57", "Fire/R09-72")[v], v, 1.0), 0.03, 0.5)
    return mix((0, whump, 1.0), (0, lp(shot(BOOM_S, v, 0.6, 0.8), 700), 0.6), (0.1, swelled(stretch("Fire/R09-58", v, 0.9), 0.1, 0.5), 0.4))


@real("combat.smoke", "Air_Industry/R17-35", "Impacts/R28-55")
def _(v):
    hiss = swelled(stretch("Air_Industry/R17-35", v, (0.8, 0.6, 1.1)[v]), 0.02, 0.5)
    pop = shot("Impacts/R28-55", v, 0.2, 1.6)
    return mix((0, pop, 1.0), (0.09, pop, 0.8), (0.05, hiss, 0.55))


@real("combat.intercept", "Guns_Machine/R30-43", WHIP)
def _(v):
    burst = stretch("Guns_Machine/R30-43", v, 0.35, (1.5, 1.8, 1.3)[v])
    return mix((0, swelled(burst, 0.001, 0.06), 1.0), (0.34, shot(BOOM_S, v, 0.3, 2.0), 0.55))


@real("combat.module_break", "Crashes/R27-17", METAL)
def _(v):
    return mix((0, shot("Crashes/R27-17", v, 0.6, 1.2), 0.9), (0, shot(METAL, v, 0.45, 1.3), 0.6), (0.02, arc(0.35, 500), 0.4), (0.12, shot(LATCH, v, 0.2, 0.6), 0.4))


@real("combat.damage_critical", "Crashes/R29-28", METAL)
def _(v):
    groan = swelled(stretch("Crashes/R29-28" if v == 0 else "Machines_1/R04-58", v, 0.9, 0.7), 0.05, 0.3)
    return mix((0, shot(METAL, v, 0.6, 0.6), 0.7), (0.03, groan, 0.8), (0, arc(0.5, 300), 0.4))


# --- deaths, weather, drop ----------------------------------------------------------------

def blast(refs, length, rate, low=0.0, debris=None):
    def make(v):
        parts = [(0, shot(refs[v], v, length, rate), 1.0)]
        if low:
            parts.append((0, thump(55, length * 0.12), low))
        if debris:
            parts.append((0.08, swelled(shot(debris, v, length * 0.8, rate), 0.05, length * 0.4), 0.35))
        return mix(*parts)
    return make


for _tag, _refs, _len, _rate, _low, _debris in [
    ("death.unit", (BOOM_S, BOOM_D, BOOM_B), 1.4, 1.1, 0.35, None),
    ("death.unit_small", (BOOM_S, BOOM_D, BOOMS), 0.9, 1.4, 0.2, None),
    ("death.unit_large", (BOOM_B, BOOM_M, BOOM_H), 2.2, 0.95, 0.5, "Crashes/R29-28"),
    ("death.building", (BOOM_W, BOOM_M, BOOM_B), 2.4, 0.95, 0.45, "Crashes/R29-32"),
    ("death.building_large", (BOOM_H, BOOM_W, BOOM_M), 3.8, 0.85, 0.6, "Crashes/R29-02"),
    ("death.own", (BOOM_D, BOOM_S, BOOM_B), 1.2, 1.15, 0.3, None),
    ("death.enemy", (BOOM_B, BOOM_D, BOOM_S), 1.2, 1.2, 0.3, None),
]:
    real(_tag, *dict.fromkeys(_refs))(blast(_refs, _len, _rate, _low, _debris))


@real("death.unit_air", "Aircraft_Props/R02-25", BOOM_B)
def _(v):
    fall = swelled(stretch("Aircraft_Props/R02-25", v, 0.9, 1.3), 0.1, 0.1)
    return mix((0, fall, 0.45), (0.75, shot((BOOM_B, BOOM_D, BOOM_S)[v], v, 1.5, 1.05), 1.0))


@real("ambient.thunder", "Nature_Rain/R22-13", "Nature_Rain/R30-28")
def _(v):
    ref = ("Nature_Rain/R22-13", "Nature_Rain/R30-28", "Nature_Rain/R30-29")[v]
    return shot(ref, 0, 5.0, 1.0, 0.4)


@real("match.drop_fall", "Aircraft_Misc/R02-44", "Nature_Wind/R22-15")
def _(v):
    s = 3.0
    air = stretch(("Nature_Wind/R22-15", "Aircraft_Misc/R02-44", "Fire/R09-60")[v], v, s)
    ramp = np.linspace(0.15, 1, air.size) ** 1.5
    return swelled(mix((0, air * ramp, 1.0), (0, lp(stretch("Explosions/R29-03", v, s), 200)[: air.size] * ramp[: n(s)], 0.6)), 0.4, 0.05)


@real("match.drop_impact", BOOM_S, METAL, "Air_Industry/R28-37")
def _(v):
    burn = swelled(stretch("Air_Industry/R28-37" if v < 2 else "Fire/R09-60", v, 2.0), 0.1, 1.4)
    return mix((0, shot(METAL, v, 0.9, 0.6), 0.8), (0, lp(shot((BOOM_S, BOOM_B, BOOM_D)[v], v, 1.0, 0.8), 900), 0.9), (0, thump(45, 0.3), 0.7), (0.25, burn, 0.5))


@real("match.drop_deploy", "Doors/R18-37", "Air_Industry/R19-39", "Doors/R18-08")
def _(v):
    hiss = swelled(stretch("Air_Industry/R19-39", v, 0.8), 0.02, 0.5)
    ramp = swelled(stretch("Doors/R18-08", v, 1.1), 0.1, 0.2)
    return mix((0, shot("Doors/R09-01", v, 0.5, 0.8), 0.6), (0.05, hiss, 0.45), (0.2, ramp, 0.7), (1.2, shot(METAL, v, 0.5, 0.9), 0.8))


@real("match.drop_ready", LATCH, TAPE)
def _(v):
    return mix((0, shot(LATCH, v, 0.3, 0.7), 1.0), (0.18, shot(TAPE, v, 0.25), 0.8), (0.34, sfx.seq([(1200, 1600), (900, 1350), (1400, 1400)][v], 0.05), 0.3))


# --- ambience and engines -------------------------------------------------------------------

def bed(ref_by_variant, length, rate=1.0, under=None, under_gain=0.4):
    def make(v):
        x = loop(ref_by_variant[v], v, length, rate)
        if under:
            y = loop(under, v, length, rate)
            m = min(x.size, y.size)
            return mix((0, x[:m], 1.0), (0, y[:m], under_gain))
        return x
    return make


for _tag, _refs, _len, _rate, _under in [
    ("ambient.menu", ("Boats/R05-39", "Aircraft_Misc/R02-20", "Machines_2/R18-32"), 14, 0.8, None),
    ("ambient.battlefield", ("Nature_Wind/R22-15", "Nature_Wind/R27-28", "Nature_Wind/R03-03"), 18, 1.0, None),
    ("ambient.combat", ("Ambience_1/R05-24", "Guns_Artillery/R30-11", "Guns_Machine/R12-17"), 18, 0.9, None),
    ("ambient.wind", ("Nature_Wind/R22-11", "Nature_Wind/R27-27", "Nature_Wind/R22-12"), 14, 1.0, None),
    ("ambient.rain", ("Nature_Rain/R22-25", "Nature_Rain/R30-25a", "Nature_Rain/R22-16"), 12, 1.0, None),
    ("unit.move_loop", ("Machines_1/R12-51", "Machines_1/R16-23", "Boats/R05-41"), 4, 1.0, None),
    ("unit.move_loop.ground", ("Machines_1/R12-51", "Machines_1/R16-23", "Cars_2/R03-48"), 4, 0.9, "Machines_1/R09-32"),
    ("unit.move_loop.air", ("Aircraft_Misc/R03-02", "Aircraft_Props/R02-28", "Machines_1/R16-46"), 4, 1.3, None),
    ("unit.move_loop.heavy", ("Boats/R05-42", "Boats/R05-51", "Trains/R16-20"), 5, 0.75, "Machines_1/R09-32"),
]:
    real(_tag, *_refs)(bed(_refs, _len, _rate, _under))


# --- units and buildings ----------------------------------------------------------------------

@real("unit.spawn", "Doors/R09-05", VARI)
def _(v):
    return mix((0, shot("Doors/R09-05", v, 0.45, 1.3), 0.7), (0.1, swelled(stretch(VARI, v, 0.4, 1.5), 0.03, 0.15), 0.7), (0.45, shot(LATCH, v, 0.2, 0.8), 0.5))


@real("unit.stop", VARI, LATCH)
def _(v):
    return mix((0, decay(stretch(VARI, v, 0.35, 0.9), 0.12), 0.8), (0.18, shot(LATCH, v, 0.2, 0.6), 0.45))


@real("unit.harvest", "Tools/R28-57", TOOL)
def _(v):
    return mix((0, shot("Tools/R28-57", v, 0.45), 0.8), (0, swelled(stretch(TOOL, v, 0.4, (0.6, 0.8, 0.45)[v]), 0.02, 0.1), 0.6))


@real("unit.deposit", "Tools/R08-57", METAL)
def _(v):
    return mix((0, shot("Tools/R08-57", v, 0.6), 1.0), (0.12, shot("Impacts/R28-56", v, 0.4), 0.6), (0.45, shot(METAL, v, 0.35, 1.2), 0.45))


@real("unit.charge", LATCH, HUM)
def _(v):
    return mix((0, shot(LATCH, v, 0.2), 0.8), (0.08, swelled(stretch(HUM, v, 0.6, 1.4), 0.2, 0.15), 0.8), (0.08, arc(0.3, 200), 0.3))


@real("unit.charged", LATCH, TAPE)
def _(v):
    return mix((0, shot(TAPE, v, 0.2), 0.9), (0.1, shot(LATCH, v, 0.2, 1.2), 0.8), (0.14, sfx.seq([1500 + 200 * v], 0.05), 0.2))


@real("unit.flat", "Sci-Fi/R20-48", LATCH)
def _(v):
    return mix((0, swelled(stretch("Sci-Fi/R20-48", v, 0.9, (1.3, 1.8, 1.0)[v]), 0.01, 0.4), 1.0), (0.75, shot(LATCH, v, 0.25, 0.6), 0.6))


@real("unit.revived", "Machines_2/R29-07", LATCH)
def _(v):
    return mix((0, shot(LATCH, v, 0.2, 0.8), 0.6), (0.08, swelled(stretch("Machines_2/R29-07", v, 0.8, 1.5), 0.1, 0.2), 1.0))


@real("unit.supply", HUM, LATCH)
def _(v):
    return mix((0, shot(LATCH, v, 0.2, 1.1), 0.6), (0.04, swelled(stretch(HUM, v, 0.35, 1.9), 0.03, 0.1), 0.7), (0.04, arc(0.3, 500), 0.5), (0.4, shot(LATCH, v + 1, 0.2, 1.3), 0.5))


@real("unit.drone_launch", LATCH, "Aircraft_Misc/R03-02")
def _(v):
    rotor = stretch("Aircraft_Misc/R03-02", v, 0.7, (2.2, 2.8, 1.8)[v])
    return mix((0, shot(LATCH, v, 0.2, 1.3), 0.8), (0.03, shot("Air_Industry/R17-01", v, 0.3, 1.5), 0.5), (0.05, swelled(rotor, 0.15, 0.25), 0.8))


@real("unit.drone_dock", "Aircraft_Misc/R03-02", LATCH)
def _(v):
    rotor = stretch("Aircraft_Misc/R03-02", v, 0.5, (2.0, 2.6, 1.7)[v])
    return mix((0, swelled(rotor, 0.02, 0.3), 0.7), (0.4, shot(METAL, v, 0.25, 2.0), 0.7), (0.5, shot(LATCH, v, 0.2), 0.8))


@real("unit.cpu_offline", TAPE, "Machines_1/R11-44")
def _(v):
    stutter = stretch("Machines_1/R11-44", v, 0.6)
    return mix((0, shot(TAPE, v, 0.3, 0.7), 0.9), (0.08, swelled(stutter, 0.01, 0.3), 0.8), (0.1, decay(crackle(0.4, 80), 0.2), 0.4))


@real("building.construction_start", METAL, STAKES, RATCHET)
def _(v):
    return mix((0, shot(METAL, v, 0.6, 0.8), 0.9), (0.25, shot(STAKES, v, 0.3), 0.8), (0.5, shot(STAKES, v + 1, 0.3), 0.7), (0.6, shot(RATCHET, v, 0.5), 0.5))


@real("building.construction_loop", STAKES, RATCHET, "Air_Industry/R30-15")
def _(v):
    if v == 0:
        return mix((0, shot(STAKES, 0, 0.3), 1.0), (0.22, shot(STAKES, 1, 0.3), 0.8), (0.44, shot(STAKES, 2, 0.35), 0.9))
    if v == 1:
        return shot(RATCHET, v, 0.7, 1.0, 0.2)
    weld = swelled(stretch("Air_Industry/R30-15", v, 0.55), 0.01, 0.1)
    return mix((0, hp(weld, 900), 0.8), (0, arc(0.55, 700), 0.5))


@real("building.demolished", "Crashes/R16-01", "Crashes/R29-04")
def _(v):
    return swelled(shot(("Crashes/R16-01", "Crashes/R29-04", "Crashes/R25-09")[v], v, 2.0, 1.1), 0.005, 0.8)


@real("building.silo_fill", "Tools/R08-57", METAL)
def _(v):
    pour = swelled(lp(stretch("Tools/R08-57", v, 0.7, 0.7), 2500), 0.05, 0.2)
    return mix((0, pour, 0.9), (0.6, shot(METAL, v, 0.7, 0.55), 0.8))


@real("building.charge_pad", HUM)
def _(v):
    x = stretch(HUM, v, 0.8, (0.9, 0.7, 1.2)[v])
    return x * np.sin(np.pi * np.linspace(0, 1, x.size)) ** 2 + 0.05 * arc(x.size / SR, 250)[: x.size]


@real("building.link_connected", LATCH, HUM)
def _(v):
    return mix((0, shot(LATCH, v, 0.25, 0.6), 1.0), (0.1, swelled(stretch(HUM, v, 0.6, 1.2), 0.05, 0.3), 0.7))


@real("building.link_broken", LATCH, WHIP)
def _(v):
    return mix((0, shot(WHIP, v, 0.15, 1.7), 0.5), (0, arc(0.35, 600), 0.9), (0.02, decay(stretch(HUM, v, 0.5, 0.8), 0.12), 0.6), (0.25, shot(LATCH, v, 0.25, 0.5), 0.6))


# --- controls: real switches and latches instead of notes ----------------------------------------

def switch(sources, chirps=()):
    """One or two clicks of hardware, with an optional faint data tone to tell the calls apart."""
    def make(v):
        parts = [(i * gap, shot(ref, v + skip, 0.14, rate, 0.5), gain) for i, (ref, rate, gain, gap, skip) in enumerate(sources)]
        if chirps:
            freqs = [f * (1, 0.8, 1.25)[v] for f in chirps]
            parts.append((0.012, sfx.seq(freqs, 0.028, 0.012, 0.0), 0.16))
        return mix(*parts)
    return make


def click(ref=LATCH, rate=1.0, skip=0, gain=1.0, gap=0.07):
    return (ref, rate, gain, gap, skip)


for _tag, _sources, _chirps in [
    ("ui.type", [click(OFFICE, 1.4)], ()),
    ("ui.minimap_click", [click(TAPE, 1.3)], (1700,)),
    ("ui.designer_run", [click(TAPE), click(OFFICE, 1.0, 1, 0.7)], (900, 1300, 1700)),
    ("ui.design_download", [click(OFFICE), click(OFFICE, 1.2, 1)], (1500, 1100)),
    ("camera.pan_edge", [click("Impacts/R28-55", 1.5)], ()),
    ("action.hotkey", [click(LATCH, 1.3)], ()),
    ("produce.queue", [click(LATCH), click(TAPE, 1.0, 0, 0.7)], (800, 1200)),
    ("produce.rejected", [click(LATCH, 0.6), click(LATCH, 0.5, 1, 0.9, 0.11)], (240, 210)),
    ("select.unit", [click(TAPE, 1.5)], (1500,)),
    ("select.units", [click(TAPE, 1.4), click(TAPE, 1.7, 1, 0.6, 0.04)], (1300, 1600)),
    ("select.building", [click(LATCH, 0.8)], (600,)),
    ("select.deselect", [click(TAPE, 1.0, 2, 0.6)], ()),
    ("select.group_assign", [click(LATCH), click(LATCH, 0.8, 1, 0.8)], (900, 900)),
    ("select.group_recall", [click(LATCH, 1.2)], (1400, 1000)),
    ("order.move", [click(TAPE, 1.1)], (1000, 1400)),
    ("order.attack", [click(LATCH, 0.9)], (520, 520, 760)),
    ("order.harvest", [click(TAPE, 0.9)], (700, 900)),
    ("order.repair", [click(RATCHET, 1.4)], (850,)),
    ("order.supply", [click(TAPE, 1.2)], (650, 950)),
    ("order.charge", [click(TAPE, 1.2, 1)], (600, 1200)),
    ("order.stop", [click(LATCH, 0.7)], (600, 400)),
    ("order.queue", [click(TAPE, 1.6)], (1100,)),
    ("order.acknowledge", [click(TAPE, 1.25)], (1050,)),
]:
    real(_tag, *dict.fromkeys(s[0] for s in _sources))(switch(_sources, _chirps))


# Status calls and alerts: a relay closing, then a faint tone that says which.
for _tag, _sources, _chirps in [
    ("match.pause", [click(LATCH, 0.7), click(TAPE, 0.8, 0, 0.7)], (660, 440)),
    ("match.resume", [click(TAPE, 0.9), click(LATCH, 0.9, 0, 0.8)], (440, 660)),
    ("match.player_away", [click(TAPE, 0.8)], (494, 370, 294)),
    ("match.player_back", [click(TAPE, 1.0)], (294, 370, 494)),
    ("match.draw_or_over", [click(LATCH, 0.6)], (523, 523, 392)),
    ("match.forfeit", [click(LATCH, 0.5)], (392, 311, 233)),
    ("match.spectate", [click(TAPE, 1.0)], (587, 784)),
    ("match.leave", [click(LATCH, 0.8)], (587, 392)),
    ("match.standings", [click(OFFICE, 1.0), click(LATCH, 1.0, 1, 0.8)], (523, 659, 784)),
    ("lobby.join", [click(TAPE, 1.0)], (523, 784)),
    ("lobby.player_joined", [click(TAPE, 1.2)], (659, 988)),
    ("lobby.player_left", [click(TAPE, 1.2)], (988, 659)),
    ("lobby.host_changed", [click(LATCH, 1.0)], (784, 988, 784)),
    ("lobby.invite_copied", [click(OFFICE, 1.3)], (1175, 1568)),
    ("lobby.ready", [click(LATCH, 0.9), click(LATCH, 1.1, 1, 0.8)], (587, 740, 880)),
    ("alert.credits_gained", [click(OFFICE, 1.8, 2, 0.5)], ()),
    ("alert.enemy_spotted", [click(LATCH, 0.8)], (740, 988, 740, 988)),
    ("alert.score_change", [click(TAPE, 1.1)], (660, 990)),
    ("camera.zoom", [click(VARI, 1.6, 0, 0.6)], ()),
]:
    real(_tag, *dict.fromkeys(s[0] for s in _sources))(switch(_sources, _chirps))


@real("menu.enter", LATCH, HUM)
def _(v):
    return mix((0, shot(LATCH, v, 0.35, 0.6), 1.0), (0.15, swelled(stretch(HUM, v, 1.0, 1.2), 0.3, 0.5), 0.6), (0.6, shot(TAPE, v, 0.25), 0.5))


if __name__ == "__main__":
    sfx.main()
