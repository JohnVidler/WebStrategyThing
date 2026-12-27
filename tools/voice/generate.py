#!/usr/bin/env python
"""Pre-bake game voice lines with one or more speech engines, then dirty them up with a radio filter.

Reads voices.yaml (the single source of truth for lines, voices, emotions and engines), writes clips and a
sound-manifest fragment to out/. Run it with the venv's Python (or `npm run voice`):

    tools/voice/.venv/Scripts/python tools/voice/generate.py [--only ID] [--profile NAME] [--engine NAME]
                                                             [--force] [--list-voices]

Nothing here touches assets/ or the game manifests: review the clips in out/, then copy the ones you want (and the
matching entries from out/sound_manifest.fragment.json) by hand. See README.md.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import yaml
from scipy import signal

import engines as eng_mod
from engines import EngineError, Job

HERE = Path(__file__).resolve().parent
SAMPLE_RATE = eng_mod.SAMPLE_RATE  # the pipeline's rate (Kokoro's native one)
SILENCE_DB = -45.0   # trim leading/trailing audio quieter than this
PAD_MS = 25          # silence kept around the trimmed voice
INFLECTIONS = ("up", "down", "flat")  # how the end of the line moves: pitch rises, falls, or is left alone
INFLECT_MODES = ("pitch", "text")     # pitch: bend the last voiced syllable; text: let the engine do it from "?" or "."
CACHE_VERSION = 4                      # bump when the processing code below changes
STATIC_TAIL_DB = -26.06                # the old exp(-3t) fade: where a burst of static has died away to by its end
# Radio events: audio the generator makes itself, written in a line's text as {name}. Each is a named preset; the config's
# `event:` table adds to and overrides these, and a preset with a new name needs its own `kind`.
EVENT_DEFAULTS = {
    "beep": {"kind": "beep", "freqs_hz": [1000], "ms": 110, "gap_ms": 60, "level_db": -4, "pad_ms": 50},
    "squelch": {"kind": "squelch", "ms": 140, "click_ms": 12, "lo_hz": 300, "hi_hz": 4500, "level_db": -8, "pad_ms": 40},
    "static": {"kind": "static", "ms": 400, "level_db": -9, "pad_ms": 30},
    # machine-voice sounds, for the robot speakers' prefixes and suffixes
    "chirp": {"kind": "sweep", "f0_hz": 900, "f1_hz": 2400, "ms": 70, "level_db": -6, "pad_ms": 40},
    "servo": {"kind": "sweep", "f0_hz": 260, "f1_hz": 620, "ms": 240, "wobble_hz": 38, "wobble_depth": 0.6,
              "level_db": -8, "pad_ms": 40},
    "ping": {"kind": "beep", "freqs_hz": [2200], "ms": 130, "level_db": -7, "pad_ms": 40},
}
EVENT_KINDS = ("beep", "squelch", "static", "sweep")
RADIO_EFFECTS = ("vocoder", "ring", "comb", "decimate_hz")


def db(x: float) -> float:
    return 10.0 ** (x / 20.0)


# --------------------------------------------------------------------------------------------------------------
# Config
# --------------------------------------------------------------------------------------------------------------
def load_config(path: Path) -> dict:
    try:
        cfg = yaml.safe_load(path.read_text(encoding="utf8"))
    except (OSError, yaml.YAMLError) as e:
        sys.exit(f"cannot read {path}: {e}")
    if not isinstance(cfg, dict):
        sys.exit(f"{path} must be a YAML mapping at the top level")
    for section in ("meta", "radio", "engine", "profile", "emotion"):
        table = cfg.get(section) or {}
        if not isinstance(table, dict):
            sys.exit(f"`{section}:` must be a mapping")
        cfg[section] = {k: (v if v is not None else {}) for k, v in table.items()} if section != "meta" else table
    cfg["line"] = cfg.get("line") or []
    meta = cfg["meta"]
    meta.setdefault("format", "mp3")
    meta.setdefault("language", "en-us")
    meta.setdefault("peak_db", -3.0)
    meta.setdefault("engines", ["kokoro"])
    meta.setdefault("inflections", ["flat"])
    meta.setdefault("tempo_jitter", 0.06)
    meta.setdefault("inflect_mode", "pitch")
    meta.setdefault("inflect_semitones", 2.0)
    meta.setdefault("inflect_ms", 300)
    meta.setdefault("inflect_hold_ms", 120)
    meta.setdefault("voiced_db", -30.0)
    if meta["format"] not in ("mp3", "ogg", "wav"):
        sys.exit(f"meta.format must be mp3, ogg or wav, not {meta['format']!r}")
    if int(meta.get("sample_rate", SAMPLE_RATE)) != SAMPLE_RATE:
        sys.exit(f"meta.sample_rate must be {SAMPLE_RATE}")
    for name in meta["inflections"]:
        if name not in INFLECTIONS:
            sys.exit(f"unknown inflection {name!r}: use {', '.join(INFLECTIONS)}")
    if meta["inflect_mode"] not in INFLECT_MODES:
        sys.exit(f"meta.inflect_mode must be one of {', '.join(INFLECT_MODES)}")

    def need_engines(where: str, names) -> None:
        if not isinstance(names, list) or not all(isinstance(n, str) for n in names):
            sys.exit(f"{where}: `engines` must be a list of engine names")
        for n in names:
            if n not in cfg["engine"] and n not in eng_mod.BUILTIN:
                sys.exit(f"{where}: engine {n!r} is not defined; add it under `engine:` "
                         f"(built in: {', '.join(eng_mod.BUILTIN)})")

    need_engines("meta", meta["engines"])
    for name, e in cfg["engine"].items():
        if e.get("type", name) not in ("kokoro", "sample", "exec"):
            sys.exit(f"engine.{name}.type must be kokoro, sample or exec")

    events = {k: dict(v) for k, v in EVENT_DEFAULTS.items()}
    for name, e in (cfg.get("event") or {}).items():
        events[name] = {**events.get(name, {}), **(e or {})}
    for name, e in events.items():
        if e.get("kind") not in EVENT_KINDS:
            sys.exit(f"event.{name}: needs `kind` ({', '.join(EVENT_KINDS)})")
        for k in ("ms", "gap_ms", "pad_ms", "click_ms", "level_db", "lo_hz", "hi_hz", "tail_db", "step_db", "steps_from_ms",
                  "f0_hz", "f1_hz", "wobble_hz", "wobble_depth"):
            if k in e and k != "ms" and not isinstance(e[k], (int, float)):
                sys.exit(f"event.{name}.{k} must be a number")
        check_ms(f"event.{name}.ms", e.get("ms", 0))
    cfg["event"] = events
    cfg["dropout"] = cfg.get("dropout") or {}
    for name, d in cfg["dropout"].items():
        check_dropout(f"dropout.{name}", d)
    profiles, emotions, radios = cfg["profile"], cfg["emotion"], cfg["radio"]
    emotions.setdefault("neutral", {})
    for name, r in radios.items():
        check_radio(f"radio.{name}", r)
    for name, p in profiles.items():
        p.setdefault("speeds", [1.0])
        if "emotions" in p:
            if not isinstance(p["emotions"], list) or not p["emotions"]:
                sys.exit(f"profile.{name}: `emotions` must be a list of emotion names")
            for en in p["emotions"]:
                if en not in emotions:
                    sys.exit(f"profile.{name}: emotion {en!r} is not defined under `emotion:`")
        radio = p.get("radio", "none")
        if radio != "none" and radio not in radios:
            sys.exit(f"profile.{name} uses radio {radio!r}, which is not defined under `radio:`")
    for name, e in emotions.items():
        for gone in ("pitch", "drift"):
            if gone in e:
                sys.exit(f"emotion.{name}: `{gone}` was removed (whole-line pitch shifting sounded wrong); use "
                         "`prefixes`, `replace`, `speed` and `inflect_scale`")
        if "engines" in e:
            need_engines(f"emotion.{name}", e["engines"])
        check_tempo(f"emotion.{name}", e)
        if "dropout" in e and e["dropout"] not in cfg["dropout"]:
            sys.exit(f"emotion.{name}: dropout {e['dropout']!r} is not defined under `dropout:`")
        for inf in e.get("inflections", []):
            if inf not in INFLECTIONS:
                sys.exit(f"emotion.{name}: unknown inflection {inf!r}: use {', '.join(INFLECTIONS)}")
        check_prefixes(f"emotion.{name}", e)
    ids = set()
    for line in cfg["line"]:
        for key in ("id", "text", "tags"):
            if key not in line:
                sys.exit(f"every line needs `{key}`: {line}")
        if not isinstance(line["text"], str) or not isinstance(line["id"], str):
            sys.exit(f"line {line['id']!r}: `id` and `text` must be strings (quote them in YAML)")
        if line["id"] in ids:
            sys.exit(f"duplicate line id {line['id']!r}")
        ids.add(line["id"])
        for pn in line.get("profiles", profiles):
            if pn not in profiles:
                sys.exit(f"line {line['id']!r} names unknown profile {pn!r}")
        for en in line_emotions(line):
            if en not in emotions:
                sys.exit(f"line {line['id']!r} names unknown emotion {en!r} (define it under `emotion:`)")
        if "engines" in line:
            need_engines(f"line {line['id']!r}", line["engines"])
        for inf in line.get("inflections", []):
            if inf not in INFLECTIONS:
                sys.exit(f"line {line['id']!r}: unknown inflection {inf!r}: use {', '.join(INFLECTIONS)}")
        if line.get("inflect_mode", "pitch") not in INFLECT_MODES:
            sys.exit(f"line {line['id']!r}: inflect_mode must be one of {', '.join(INFLECT_MODES)}")
        check_prefixes(f"line {line['id']!r}", line)
        check_tempo(f"line {line['id']!r}", line)
        if "dropout" in line and line["dropout"] not in cfg["dropout"]:
            sys.exit(f"line {line['id']!r}: dropout {line['dropout']!r} is not defined under `dropout:`")
        if "cut" in line:
            check_cut(f"line {line['id']!r}", line["cut"])
    return cfg


def check_radio(where: str, r: dict) -> None:
    """The optional machine-voice effects of a radio preset (the plain filter settings are not checked)."""
    for key in ("vocoder", "ring", "comb"):
        if key in r and not isinstance(r[key], dict):
            sys.exit(f"{where}.{key} must be a mapping")
    voc = r.get("vocoder") or {}
    if voc and not (isinstance(voc.get("bands", 16), int) and 4 <= voc.get("bands", 16) <= 64):
        sys.exit(f"{where}.vocoder.bands must be a whole number from 4 to 64")
    if voc and voc.get("carrier", "saw") not in ("saw", "square"):
        sys.exit(f"{where}.vocoder.carrier must be saw or square")
    comb = r.get("comb") or {}
    if comb and not (0 < comb.get("ms", 4) <= 30 and 0 <= comb.get("feedback", 0.5) < 0.95):
        sys.exit(f"{where}.comb: ms must be 0 to 30 and feedback below 0.95")
    if "decimate_hz" in r and not (isinstance(r["decimate_hz"], (int, float)) and 1000 <= r["decimate_hz"] <= 24000):
        sys.exit(f"{where}.decimate_hz must be a number from 1000 to 24000")


def check_tempo(where: str, table: dict) -> None:
    j = table.get("tempo_jitter")
    if j is not None and not (isinstance(j, (int, float)) and not isinstance(j, bool) and 0 <= j < 0.5):
        sys.exit(f"{where}: tempo_jitter must be a number from 0 to 0.5 (a fraction of the tempo)")


def check_dropout(where: str, d) -> None:
    if not isinstance(d, dict):
        sys.exit(f"{where} must be a mapping")
    known = {"rate_hz", "depth", "static_db", "bed_db", "tail_ms", "worsen"}
    if set(d) - known:
        sys.exit(f"{where}: unknown setting(s) {sorted(set(d) - known)}; known: {sorted(known)}")
    for k in known - {"worsen"}:
        if k in d and not isinstance(d[k], (int, float)):
            sys.exit(f"{where}.{k} must be a number")
    if not 0 < d.get("depth", 0.8) <= 1 or not 0.1 <= d.get("rate_hz", 3) <= 60:
        sys.exit(f"{where}: depth must be above 0 and at most 1, rate_hz from 0.1 to 60")


def check_ms(where: str, v) -> None:
    """A length in milliseconds: a number, or a [min, max] pair (a random length per clip)."""
    ok = isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0
    if isinstance(v, list):
        ok = len(v) == 2 and all(isinstance(x, (int, float)) and x >= 0 for x in v) and v[0] <= v[1]
    if not ok:
        sys.exit(f"{where} must be a number of milliseconds, or a [min, max] pair")


def check_cut(where: str, c) -> None:
    if not isinstance(c, dict):
        sys.exit(f"{where}: `cut` must be a mapping (at / ms / fraction, static_ms, static_db, jitter_ms, fade_ms, crackle)")
    known = {"at", "ms", "fraction", "static_ms", "static_db", "jitter_ms", "fade_ms", "crackle", "tail_db", "steps",
             "step_ms", "step_db", "steps_from_ms"}
    if set(c) - known:
        sys.exit(f"{where}: unknown cut setting(s) {sorted(set(c) - known)}; known: {sorted(known)}")
    where_keys = [k for k in ("at", "ms", "fraction") if k in c]
    if len(where_keys) != 1:
        sys.exit(f"{where}: `cut` needs exactly one of at (text heard before the cut), ms or fraction")
    if "at" in c and not isinstance(c["at"], str):
        sys.exit(f"{where}: cut.at must be a string (quote it)")
    for k in ("ms", "jitter_ms", "fade_ms", "steps_from_ms"):
        if k in c and (not isinstance(c[k], (int, float)) or c[k] < 0):
            sys.exit(f"{where}: cut.{k} must be a number of at least 0")
    for k in ("static_ms", "step_ms"):
        if k in c:
            check_ms(f"{where}: cut.{k}", c[k])
    for k in ("static_db", "tail_db", "step_db"):
        if k in c and not isinstance(c[k], (int, float)):
            sys.exit(f"{where}: cut.{k} must be a number")
    if "fraction" in c and not (isinstance(c["fraction"], (int, float)) and 0 < c["fraction"] < 1):
        sys.exit(f"{where}: cut.fraction must be between 0 and 1")


def check_prefixes(where: str, table: dict) -> None:
    if "prefixes" not in table:
        return
    pre = table["prefixes"]
    if not isinstance(pre, list) or not all(isinstance(p, str) for p in pre):
        sys.exit(f"{where}: `prefixes` must be a list of strings (quote each one)")
    slugs = [slug(p) for p in pre]
    if len(set(slugs)) != len(slugs):
        sys.exit(f"{where}: two prefixes look the same once reduced to letters: {pre}")


def slug(text: str) -> str:
    """A prefix reduced to lower-case letters for file names; the empty prefix (no prefix) is "plain"."""
    s = "".join(c if c.isalnum() else "-" for c in text.lower()).strip("-")
    return "-".join(p for p in s.split("-") if p) or "plain"


def line_emotions(line: dict) -> list[str]:
    """A line's `emotion` may be one name or a list (one set of clips per emotion). Default: neutral."""
    e = line.get("emotion", "neutral")
    return [e] if isinstance(e, str) else list(e)


def expand_tags(tags: list, profile: str) -> list:
    """A line's `voice.<name>` tags written once become `voice.<profile>.<name>` for each profile that says it, so the
    game can pick a speaker's own clips. Other tags (alert.*, combat.* ...) are used as written."""
    return [("voice." + profile + "." + t[len("voice."):]) if t.startswith("voice.") else t for t in tags]


def spoken_text(text: str, emotion: dict) -> str:
    """The line with the emotion's literal replacements applied (e.g. "!" -> ".")."""
    for old, new in emotion.get("replace", []):
        text = text.replace(old, new)
    return text


def with_ending(text: str, inflection: str) -> str:
    """Text mode: the engine's own intonation does the tick. "up" ends the line in "?", "down" in "." """
    if inflection == "flat":
        return text
    core = text.rstrip(" .!?\u2026")
    return core + ("?" if inflection == "up" else ".")


def profile_voice(prof: dict, engine_name: str, kind: str) -> str | None:
    """A profile's voice for an engine: `voices.<engine>`, or for Kokoro the `voice` shorthand."""
    v = (prof.get("voices") or {}).get(engine_name)
    if v is None and kind == "kokoro":
        v = prof.get("voice")
    return v


def engine_options(engine_name: str, *tables: dict) -> dict:
    """Options for an engine merged from a profile, a line's emotion and the line (later wins)."""
    out: dict = {}
    for t in tables:
        out.update((t.get("options") or {}).get(engine_name) or {})
    return out


def cache_key(payload: dict) -> str:
    """Hash of everything that changes the audio, so unchanged clips are skipped on the next run."""
    return hashlib.sha256(json.dumps({**payload, "v": CACHE_VERSION}, sort_keys=True).encode()).hexdigest()[:16]


# --------------------------------------------------------------------------------------------------------------
# Post-processing
# --------------------------------------------------------------------------------------------------------------
def trim(audio: np.ndarray) -> np.ndarray:
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak <= 0:
        return audio
    loud = np.flatnonzero(np.abs(audio) > db(SILENCE_DB) * peak)
    pad = int(SAMPLE_RATE * PAD_MS / 1000)
    return audio[max(0, loud[0] - pad): loud[-1] + 1 + pad]


def shape_tail(audio: np.ndarray, tail_st: float, tail_ms: float, voiced_db: float, hold_ms: float = 0.0) -> np.ndarray:
    """The up- or down-tick: bend the pitch of the end of the line by resampling it at a changing rate.

    The bend eases in over `tail_ms` and reaches its full size `hold_ms` before the voice stops (the last sample above
    `voiced_db` relative to the loudest, so breath and decay after it are not counted), then holds. The hold matters:
    the end of a word is its quietest part, so a bend that only completes at the very end is gone before it can be
    heard. Everything before the ramp is left exactly as the engine made it, so the rest of the line keeps its natural
    sound. Playing faster raises pitch and shortens the audio, so a rising tail ends a little sooner and a falling
    one a little later.
    """
    n = audio.size
    if n < 8 or tail_st == 0:
        return audio
    loud = np.flatnonzero(np.abs(audio) > db(voiced_db) * np.max(np.abs(audio)))
    voiced_end = int(loud[-1]) + 1 if loud.size else n
    ramp_end = max(1, voiced_end - int(SAMPLE_RATE * hold_ms / 1000))
    tail_n = min(ramp_end, max(1, int(SAMPLE_RATE * tail_ms / 1000)))
    semis = np.zeros(n)
    ease = np.linspace(0.0, 1.0, tail_n)
    semis[ramp_end - tail_n: ramp_end] = tail_st * (ease * ease * (3.0 - 2.0 * ease))  # smoothstep: no kink
    semis[ramp_end:] = tail_st
    step = 2.0 ** (-semis / 12.0)                  # output samples produced per source sample (1/rate)
    out_time = np.concatenate([[0.0], np.cumsum(step)])
    out_n = max(1, int(out_time[-1]))
    src_pos = np.interp(np.arange(out_n), out_time, np.arange(n + 1))
    return np.interp(src_pos, np.arange(n), audio)


def bandpass(audio: np.ndarray, lo: float, hi: float) -> np.ndarray:
    sos = signal.butter(4, [lo, hi], btype="bandpass", fs=SAMPLE_RATE, output="sos")
    return signal.sosfilt(sos, audio)


def voiced_span(audio: np.ndarray, voiced_db: float) -> tuple[int, int]:
    """First and one-past-last sample above `voiced_db` of the peak (the voice without padding and breath)."""
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    loud = np.flatnonzero(np.abs(audio) > db(voiced_db) * peak) if peak > 0 else np.zeros(0, dtype=int)
    return (int(loud[0]), int(loud[-1]) + 1) if loud.size else (0, audio.size)


def cut_weight(text: str) -> float:
    """How much speaking time a piece of text takes, roughly: its letters and digits, plus a little for a pause
    ("..."). {tags} are not spoken and do not count. Used to turn "cut after this text" into a position."""
    text = eng_mod.TAG.sub("", text).lower()
    return sum(c.isalnum() for c in text) + 2.0 * (text.count("...") + text.count("\u2026"))


def resolve_cut(line: dict, text: str, recorded: bool, emotion: dict | None = None) -> dict:
    """The line's `cut:` with the position worked out: a fraction of the voiced span (from `at`/`fraction`) or `ms`."""
    c = line["cut"]
    out = {"static_ms": 450.0, "static_db": float(c.get("static_db", -9)),
           "jitter_ms": float(c.get("jitter_ms", 0)), "fade_ms": float(c.get("fade_ms", 3)),
           "crackle": bool(c.get("crackle", True))}
    if "static_ms" in c:
        out["static_ms"] = [float(x) for x in c["static_ms"]] if isinstance(c["static_ms"], list) else float(c["static_ms"])
    for k in ("tail_db", "steps", "step_ms", "step_db", "steps_from_ms"):
        if k in c:
            out[k] = c[k]
    if "ms" in c:
        out["ms"] = float(c["ms"])
    elif "fraction" in c:
        out["fraction"] = float(c["fraction"])
    else:
        if recorded:
            sys.exit(f"line {line['id']!r}: cut.at needs text to measure, and the sample engine has none; use cut.ms or cut.fraction")
        at = spoken_text(c["at"], emotion or {})  # the emotion's text swaps apply to the cut point as to the line
        norm = lambda s: "".join(ch for ch in eng_mod.TAG.sub("", s).lower() if ch.isalnum())  # noqa: E731
        if not norm(text).startswith(norm(at)) or not norm(at):
            sys.exit(f"line {line['id']!r}: cut.at {c['at']!r} is not the start of the line's text {text!r}")
        frac = cut_weight(at) / cut_weight(text)
        if frac >= 1.0:
            sys.exit(f"line {line['id']!r}: cut.at is the whole line, so nothing would be cut off")
        out["fraction"] = round(frac, 4)
    return out


def make_static(n: int, rng: np.random.Generator, peak: float, level_db: float, crackle: bool,
                tail_db: float = STATIC_TAIL_DB, steps: bool = True, step_ms=(150, 450), step_db: float = 9.0,
                steps_from_ms: float = 600.0) -> np.ndarray:
    """A burst of radio static: band-limited noise that starts at `level_db` relative to the voice's `peak` and dies
    away (to `tail_db` by its end; set it higher, say -12, to keep a steady bed under a long burst), wobbling in level,
    with optional sparse crackle.

    From `steps_from_ms` on, the level also moves in steps (each `step_ms` long, a random 0 to `step_db` dB down, with
    short ramps between): other traffic keying up and down on the channel. Short bursts are not affected."""
    if n <= 0:
        return np.zeros(0)
    t = np.linspace(0.0, 1.0, n)
    hiss = bandpass(rng.standard_normal(n), 120.0, 7000.0)
    wobble = 0.65 + 0.35 * np.clip(bandpass(rng.standard_normal(n), 4.0, 40.0) * 8.0, -1.0, 1.0)
    out = hiss * wobble
    if crackle:
        pops = (rng.random(n) < 0.0025) * rng.choice([-1.0, 1.0], n) * rng.uniform(1.0, 3.0, n)
        out = out + bandpass(pops, 800.0, 9000.0) * 2.5
    out = out * 10.0 ** (tail_db * t / 20.0)
    start = int(SAMPLE_RATE * steps_from_ms / 1000)
    if steps and step_db > 0 and n > start:
        lo, hi = (step_ms, step_ms) if isinstance(step_ms, (int, float)) else (step_ms[0], step_ms[1])
        gain = np.ones(n)
        pos = start
        while pos < n:
            length = max(1, int(SAMPLE_RATE * rng.uniform(lo, hi) / 1000))
            gain[pos: pos + length] = db(-rng.uniform(0.0, step_db))
            pos += length
        k = max(1, int(SAMPLE_RATE * 0.006))  # 6 ms ramps, so a step is not a click
        out = out * np.convolve(gain, np.ones(k) / k, mode="same")
    return out * (peak * db(level_db) / max(1e-9, float(np.max(np.abs(out)))))


def static_burst(rng: np.random.Generator, peak: float, ms, level_db: float, p: dict) -> np.ndarray:
    """A burst of static from a settings table (a cut's `static_*` keys or an event preset). `ms` may be a [min, max] pair."""
    if isinstance(ms, (list, tuple)):
        ms = rng.uniform(ms[0], ms[1])
    out = make_static(int(SAMPLE_RATE * float(ms) / 1000), rng, peak, level_db, bool(p.get("crackle", True)),
                      float(p.get("tail_db", STATIC_TAIL_DB)), bool(p.get("steps", True)), p.get("step_ms", (150, 450)),
                      float(p.get("step_db", 9.0)), float(p.get("steps_from_ms", 600.0)))
    drive = float(p.get("drive", 0))
    if drive > 0 and out.size:  # clipped: a harsh rasp at the same peak, instead of a soft hiss
        top = peak * db(level_db)
        out = np.tanh(out / top * drive) / np.tanh(drive) * top
    return out


def make_event(p: dict, rng: np.random.Generator, peak: float) -> np.ndarray:
    """A radio event as audio, padded with silence either side. `peak` is the loudest speech in the clip; the event's
    level is `level_db` relative to it."""
    kind, level = p["kind"], float(p.get("level_db", -6))
    if kind == "beep":
        freqs = p.get("freqs_hz") or [1000]
        n = int(SAMPLE_RATE * float(p.get("ms", 110)) / 1000)
        t = np.arange(n) / SAMPLE_RATE
        edge = np.minimum(np.minimum(t / 0.004, (n / SAMPLE_RATE - t) / 0.008), 1.0).clip(0.0, 1.0)  # no clicks
        gap = np.zeros(int(SAMPLE_RATE * float(p.get("gap_ms", 60)) / 1000))
        pieces = []
        for i, f in enumerate(freqs):
            pieces.append(np.sin(2 * np.pi * float(f) * t) * edge)
            if i < len(freqs) - 1:
                pieces.append(gap)
        sound = np.concatenate(pieces) * peak * db(level)
    elif kind == "sweep":  # a tone gliding from f0 to f1, optionally wobbling in level (a servo whine, a chirp)
        n = max(2, int(SAMPLE_RATE * float(p.get("ms", 80)) / 1000))
        t = np.arange(n) / SAMPLE_RATE
        freq = np.linspace(float(p.get("f0_hz", 800)), float(p.get("f1_hz", 2000)), n)
        edge = np.minimum(np.minimum(t / 0.004, (n / SAMPLE_RATE - t) / 0.01), 1.0).clip(0.0, 1.0)
        depth = float(p.get("wobble_depth", 0.0))
        wob = 1.0 - depth * 0.5 * (1.0 - np.cos(2 * np.pi * float(p.get("wobble_hz", 0)) * t))
        sound = np.sin(2 * np.pi * np.cumsum(freq) / SAMPLE_RATE) * edge * wob * peak * db(level)
    elif kind == "squelch":
        lo, hi = float(p.get("lo_hz", 300)), float(p.get("hi_hz", 4500))
        sound = burst(float(p.get("ms", 140)), rng, lo, hi, 3.0)
        click = burst(float(p.get("click_ms", 12)), rng, lo, hi, 4.0) * 1.6
        sound[: click.size] += click[: sound.size]
        sound = sound * (peak * db(level) / max(1e-9, float(np.max(np.abs(sound)))))
    else:
        sound = static_burst(rng, peak, p.get("ms", 400), level, p)
    pad = np.zeros(int(SAMPLE_RATE * float(p.get("pad_ms", 40)) / 1000))
    return np.concatenate([pad, sound, pad])


def split_events(text: str, events: dict) -> list[tuple[str, str]]:
    """A line's text as an ordered list of ("speech", text) and ("event", name). Only `{names}` that are radio events
    split the text; any other {tag} stays in the speech for the engine."""
    parts, last = [], 0
    for m in eng_mod.TAG.finditer(text):
        if m.group(1) in events:
            if text[last:m.start()].strip():
                parts.append(("speech", text[last:m.start()].strip()))
            parts.append(("event", m.group(1)))
            last = m.end()
    if text[last:].strip() or not parts:
        parts.append(("speech", text[last:].strip()))
    return parts


def apply_cut(audio: np.ndarray, main_start: int, cut: dict, speech: list, rng: np.random.Generator) -> tuple[np.ndarray, float]:
    """Cut the transmission off mid-line and follow it with static. Returns the audio and the cut time in seconds.

    The position is `ms` after the line starts, or `fraction` of the way through the line's speech: found among the
    speech pieces (`speech`: start sample, voiced start, voiced end, text weight for each) by walking the text weights,
    so radio events in the line do not throw it off, and anything after the cut is dropped. It is estimated from the
    text, so give or take a hundred milliseconds: check it by ear, nudge with `ms`, or add `jitter_ms` so each take cuts
    at a slightly different point."""
    if "ms" in cut:
        pos = main_start + int(SAMPLE_RATE * cut["ms"] / 1000)
    else:
        total = sum(w for *_, w in speech)
        target, cum = cut["fraction"] * total, 0.0
        pos = speech[-1][0] + speech[-1][2] if speech else audio.size
        for start, vs, ve, w in speech:
            if w > 0 and cum + w >= target:
                pos = start + vs + int((ve - vs) * (target - cum) / w)
                break
            cum += w
    if cut["jitter_ms"]:
        pos += int(rng.uniform(-1.0, 1.0) * SAMPLE_RATE * cut["jitter_ms"] / 1000)
    pos = max(main_start + 1, min(audio.size, pos))
    head = audio[:pos].copy()
    fade = min(head.size, int(SAMPLE_RATE * cut["fade_ms"] / 1000))
    if fade:
        head[-fade:] *= np.linspace(1.0, 0.0, fade)
    peak = float(np.max(np.abs(audio))) if audio.size else 1.0
    static = static_burst(rng, peak, cut["static_ms"], cut["static_db"], cut)
    return np.concatenate([head, static]), pos / SAMPLE_RATE


def burst(ms: float, rng: np.random.Generator, lo: float, hi: float, decay: float) -> np.ndarray:
    """A short band-limited noise burst with an exponential decay (a key click or squelch tail)."""
    n = max(1, int(SAMPLE_RATE * ms / 1000))
    noise = bandpass(rng.standard_normal(n), lo, hi)
    noise /= max(1e-9, np.max(np.abs(noise)))
    return noise * np.exp(-decay * np.linspace(0.0, 1.0, n))


def vocode(audio: np.ndarray, bands: int, carrier_hz: float, mix: float, carrier: str = "saw") -> np.ndarray:
    """A channel vocoder: the speech's loudness in each frequency band shapes the same band of a fixed-pitch buzz. The
    words stay readable but the pitch is gone (Kokoro cannot flatten its own pitch), which is what makes a voice robotic.
    Some of the dry voice stays in (1 - mix) so consonants and hiss are not lost."""
    n = audio.size
    if n < 64:
        return audio
    phase = (np.arange(n) / SAMPLE_RATE * carrier_hz) % 1.0
    buzz = (2.0 * phase - 1.0) if carrier == "saw" else np.where(phase < 0.5, 1.0, -1.0)
    edges = np.geomspace(120.0, 8000.0, bands + 1)
    follow = signal.butter(2, 60.0, btype="lowpass", fs=SAMPLE_RATE, output="sos")
    out = np.zeros(n)
    for lo, hi in zip(edges[:-1], edges[1:]):
        sos = signal.butter(2, [lo, hi], btype="bandpass", fs=SAMPLE_RATE, output="sos")
        env = np.clip(signal.sosfilt(follow, np.abs(signal.sosfilt(sos, audio))), 0.0, None)
        out += signal.sosfilt(sos, buzz) * env
    out *= float(np.std(audio)) / max(1e-9, float(np.std(out)))
    return out * mix + audio * (1.0 - mix)


def ring_mod(audio: np.ndarray, hz: float, mix: float) -> np.ndarray:
    """Ring modulation at `hz`, blended with the dry voice by `mix`: a metallic, inhuman edge."""
    carrier = np.sin(2 * np.pi * hz * np.arange(audio.size) / SAMPLE_RATE)
    return audio * (1.0 - mix) + audio * carrier * mix


def comb_filter(audio: np.ndarray, ms: float, feedback: float) -> np.ndarray:
    """A short feedback delay (2 to 6 ms): a hollow, tube-like resonance."""
    d = max(1, int(SAMPLE_RATE * ms / 1000))
    a = np.zeros(d + 1)
    a[0], a[d] = 1.0, -feedback
    return signal.lfilter([1.0], a, audio)


def decimate(audio: np.ndarray, hz: float) -> np.ndarray:
    """Hold each sample until the next one at a lower rate `hz`: a grainy, low-fi digital sound (aliasing is the point)."""
    idx = (np.floor(np.arange(audio.size) * hz / SAMPLE_RATE) * SAMPLE_RATE / hz).astype(int)
    return audio[np.minimum(idx, audio.size - 1)]


def stretch(audio: np.ndarray, rate: float) -> np.ndarray:
    """Change the tempo without changing the pitch (waveform-similarity overlap-add): `rate` 1.2 is 20 per cent faster.
    Used for engines that have no speed control of their own (Chatterbox)."""
    if abs(rate - 1.0) < 0.01 or audio.size < SAMPLE_RATE // 10:
        return audio
    n = int(SAMPLE_RATE * 0.032)
    hop = n // 2
    seek = int(SAMPLE_RATE * 0.008)
    pad = np.concatenate([np.zeros(seek), audio, np.zeros(n + 2 * seek)])
    out_n = int(audio.size / rate)
    out, norm = np.zeros(out_n + 2 * n), np.zeros(out_n + 2 * n)
    win = np.hanning(n)
    prev = seek  # where the previous frame was taken from (in `pad`)
    for i in range(int(out_n / hop) + 1):
        target = seek + int(i * hop * rate)
        if target + seek + n >= pad.size:
            break
        if i == 0:
            start = target
        else:
            ref = pad[prev + hop: prev + hop + n]  # what the previous frame would naturally have continued with
            seg = pad[target - seek: target + seek + n]
            if ref.size < n or seg.size < n + 2 * seek:
                break
            start = target - seek + int(np.argmax(np.correlate(seg, ref, "valid")))
        out[i * hop: i * hop + n] += pad[start: start + n] * win
        norm[i * hop: i * hop + n] += win
        prev = start
    return out[:out_n] / np.maximum(norm[:out_n], 1e-3)


def dropout_fx(audio: np.ndarray, p: dict, rng: np.random.Generator) -> np.ndarray:
    """Losing the signal: the voice is cross-faded with static by a random, wandering amount, over a steady bed of
    noise, and the clip ends in static. `rate_hz` is how fast the fading wanders (slow is a fading link, fast is a
    glitching one), `depth` how much of the voice is lost at the worst moments, `static_db` the static's level relative
    to the voice, `bed_db` the steady bed under it, `worsen` (default on) makes the loss grow towards the end."""
    tail = int(SAMPLE_RATE * float(p.get("tail_ms", 250)) / 1000)
    total = audio.size + tail
    peak = float(np.max(np.abs(audio))) if audio.size else 1.0
    x = np.concatenate([audio, np.zeros(tail)])
    lowpass = signal.butter(2, float(p.get("rate_hz", 3.0)), btype="lowpass", fs=SAMPLE_RATE, output="sos")
    wander = signal.sosfilt(lowpass, rng.standard_normal(total))
    wander /= max(1e-9, float(np.std(wander)))
    bias = np.linspace(-0.5, 1.5, total) if p.get("worsen", True) else np.zeros(total)
    lost = 1.0 / (1.0 + np.exp(-(2.2 * wander + bias)))  # 0 = clear, 1 = gone
    lost[audio.size:] = 1.0
    depth = float(p.get("depth", 0.8))
    static_db = float(p.get("static_db", -10.0))
    hiss = make_static(total, rng, peak, static_db, True, 0.0, False)
    bed = db(float(p.get("bed_db", -24.0)) - static_db)
    return x * (1.0 - depth * lost) + hiss * (depth * lost + bed)


def radio_filter(audio: np.ndarray, p: dict, rng: np.random.Generator) -> np.ndarray:
    lo, hi = float(p.get("highpass_hz", 300)), float(p.get("lowpass_hz", 3400))
    voice = bandpass(audio, lo, hi)
    voice /= max(1e-9, np.max(np.abs(voice)))
    # machine-voice effects, before the distortion so it glues them together
    if p.get("decimate_hz"):
        voice = decimate(voice, float(p["decimate_hz"]))
    if p.get("vocoder"):
        v = p["vocoder"]
        voice = vocode(voice, int(v.get("bands", 16)), float(v.get("carrier_hz", 120)), float(v.get("mix", 0.9)),
                       v.get("carrier", "saw"))
    if p.get("ring"):
        voice = ring_mod(voice, float(p["ring"].get("hz", 100)), float(p["ring"].get("mix", 0.3)))
    if p.get("comb"):
        voice = comb_filter(voice, float(p["comb"].get("ms", 4)), float(p["comb"].get("feedback", 0.5)))
    voice /= max(1e-9, np.max(np.abs(voice)))
    drive = float(p.get("drive", 1.5))
    voice = np.tanh(voice * drive) / np.tanh(drive)          # soft clip, peak stays at 1
    bits = p.get("bits")
    if bits:                                                   # coarse quantiser for a crunchy, digital edge
        steps = 2.0 ** (int(bits) - 1)
        voice = np.round(voice * steps) / steps
    voice = bandpass(voice, lo, hi)                           # tidy up the distortion's top end
    voice /= max(1e-9, np.max(np.abs(voice)))

    key_n = int(SAMPLE_RATE * float(p.get("keyclick_ms", 0)) / 1000)
    tail_n = int(SAMPLE_RATE * float(p.get("squelch_ms", 0)) / 1000)
    head = burst(p["keyclick_ms"], rng, lo, hi, 5.0) * 0.5 if key_n else np.zeros(0)
    tail = burst(p["squelch_ms"], rng, lo, hi, 3.0) * 0.35 if tail_n else np.zeros(0)
    out = np.concatenate([head, voice, tail])

    hiss_db = p.get("noise_db")
    if hiss_db is not None:
        hiss = bandpass(rng.standard_normal(out.size), lo, hi)
        hiss *= db(float(hiss_db)) / max(1e-9, float(np.std(hiss)))
        out = out + hiss
    return out


def finish(audio: np.ndarray, peak_db: float) -> np.ndarray:
    fade = int(SAMPLE_RATE * 0.004)
    audio = audio.copy()
    if audio.size > 2 * fade:
        audio[:fade] *= np.linspace(0, 1, fade)
        audio[-fade:] *= np.linspace(1, 0, fade)
    audio *= db(peak_db) / max(1e-9, float(np.max(np.abs(audio))))
    return audio.astype(np.float32)


def write(path: Path, audio: np.ndarray, fmt: str) -> None:
    kw = {"wav": {"subtype": "PCM_16"}, "ogg": {"subtype": "VORBIS"}, "mp3": {"subtype": "MPEG_LAYER_III"}}[fmt]
    sf.write(path, audio, SAMPLE_RATE, format=fmt.upper(), **kw)


def assemble(spec: dict, segments: dict, cfg: dict) -> np.ndarray:
    """One clip: [prefix, pause,] the line's speech and radio events, then the cut or the end-of-line tick, then the
    radio filter."""
    meta = cfg["meta"]
    voiced_db, key = float(meta["voiced_db"]), int(spec["key"], 16)
    parts = spec["parts"]
    rate = spec.get("rate", 1.0)

    def seg(job) -> np.ndarray:  # an engine with no speed control of its own is time-stretched here
        return stretch(segments[job.key()], rate) if rate != 1.0 else segments[job.key()]

    speech_audio = [seg(p[1]) for p in parts if p[0] == "speech"]
    ref_peak = max([float(np.max(np.abs(a))) for a in speech_audio if a.size] or [1.0])  # events are set against this
    ev_rng = np.random.default_rng(key ^ 0xE7E47)

    pieces: list[np.ndarray] = []
    if spec["prefix_job"] is not None:  # its own synthesis, so its intonation does not bleed into the line
        gap = np.zeros(int(SAMPLE_RATE * spec["pause_ms"] / 1000))
        pieces.append(np.concatenate([seg(spec["prefix_job"]), gap]))
    main_start = sum(p.size for p in pieces)
    starts, spans, pos = [], [], main_start  # where each part begins; the speech parts' timing, for placing a cut
    for part in parts:
        if part[0] == "event":
            a = make_event(cfg["event"][part[1]], ev_rng, ref_peak)
        else:
            a = seg(part[1])
            vs, ve = voiced_span(a, voiced_db)
            spans.append((pos, vs, ve, part[2]))
        starts.append(pos)
        pieces.append(a)
        pos += a.size
    audio = np.concatenate(pieces)

    if spec["cut"]:  # cut off mid-line, so there is no end of the line to bend
        audio, spec["cut_at_s"] = apply_cut(audio, main_start, spec["cut"], spans, np.random.default_rng(key ^ 0x5EED))
    elif spec["mode"] == "pitch" and spec["inflection"] != "flat":
        tail = spec["semis"] if spec["inflection"] == "up" else -spec["semis"]
        if parts[-1][0] == "speech":
            audio = shape_tail(audio, tail, float(meta["inflect_ms"]), voiced_db, float(meta["inflect_hold_ms"]))
        else:  # the line ends in a beep or squelch: bend the last speech, not the event
            last = max(i for i, p in enumerate(parts) if p[0] == "speech")
            lo, hi = starts[last], starts[last] + seg(parts[last][1]).size
            audio = np.concatenate([audio[:lo], shape_tail(audio[lo:hi], tail, float(meta["inflect_ms"]), voiced_db,
                                                              float(meta["inflect_hold_ms"])), audio[hi:]])
    radio = spec["radio"]
    if radio != "none":
        rng = np.random.default_rng(key)  # same clip, same static, every run
        audio = radio_filter(audio, cfg["radio"][radio], rng)
    if spec.get("dropout"):
        audio = dropout_fx(audio, spec["dropout"], np.random.default_rng(key ^ 0xD0D0))
    return finish(audio, float(meta["peak_db"]))


# --------------------------------------------------------------------------------------------------------------
# Review page
# --------------------------------------------------------------------------------------------------------------
def write_review_page(path: Path, cfg: dict, clips: list[dict]) -> None:
    """A static page: one row per line and emotion, one column per profile, a labelled player per clip."""
    from html import escape
    rows = []
    for line in cfg["line"]:
        for ename in line_emotions(line):
            cells = []
            for pname, prof in cfg["profile"].items():
                mine = [c for c in clips if (c["line"], c["emotion"], c["profile"]) == (line["id"], ename, pname)]
                if not mine:
                    continue
                players = "".join(
                    f'<div><small>{escape(c["engine"])} &middot; {escape(c["inflection"])} {c["take"]}'
                    + (f' &middot; &ldquo;{escape(c["prefix"])}&rdquo;' if c["prefix"] else "")
                    + f'</small><br><audio controls preload="none" src="{escape(c["name"])}"></audio></div>'
                    for c in mine)
                cells.append(f"<td><b>{escape(pname)}</b><br><small>radio: {escape(prof.get('radio', 'none'))}</small>"
                             f"{players}</td>")
            rows.append(f"<tr><th>{escape(line['text'])}<br><b class=e>{escape(ename)}</b><br>"
                        f"<small>{escape(line['id'])} &rarr; {escape(', '.join(line['tags']))}</small></th>"
                        f"{''.join(cells)}</tr>")
    path.write_text(
        "<!doctype html><meta charset=utf-8><title>Voice lines</title>"
        "<style>body{font:14px system-ui;background:#111;color:#ddd;padding:1em}table{border-collapse:collapse}"
        "th,td{border:1px solid #333;padding:.5em;vertical-align:top;text-align:left}audio{height:30px;width:220px}"
        "small{color:#888}.e{color:#e8b04a}div{margin-top:.4em}</style><h1>Voice lines</h1><table>"
        + "".join(rows) + "</table>", encoding="utf8")


# --------------------------------------------------------------------------------------------------------------
# Planning: every clip the config asks for, before anything is synthesised
# --------------------------------------------------------------------------------------------------------------
def render_parts(base_parts: list, inflection: str, mode: str, engine, sample) -> list | None:
    """The line's parts as the engine will be given them: ("speech", text, weight) and ("event", name). None if the
    engine cannot voice something in it. Text-mode inflection ends the last speech part in "?" or "."; a recording
    is a single speech part holding its file name."""
    if engine.kind == "sample":
        return [("speech", sample, 1.0)]  # no text to weigh: `fraction` is then a fraction of the recording
    last = max((i for i, p in enumerate(base_parts) if p[0] == "speech"), default=-1)
    out = []
    for i, (kind, value) in enumerate(base_parts):
        if kind == "event":
            out.append(("event", value))
            continue
        src = with_ending(value, inflection) if mode == "text" and i == last else value
        r = engine.render(src)
        if r is None:
            return None
        out.append(("speech", r, cut_weight(value)))
    return out


def plan_clips(cfg: dict, get_engine, args, out: Path, index: dict, notes: set) -> list[dict]:
    meta, profiles, fmt = cfg["meta"], cfg["profile"], cfg["meta"]["format"]
    specs: list[dict] = []
    for line in cfg["line"]:
        for ename in line_emotions(line):
            emo = cfg["emotion"][ename]
            semis = float(meta["inflect_semitones"]) * float(emo.get("inflect_scale", 1.0))
            for engname in line.get("engines") or emo.get("engines") or meta["engines"]:
                engine = get_engine(engname)
                recorded = engine.kind == "sample"
                mode = "pitch" if recorded else line.get("inflect_mode", meta["inflect_mode"])
                # a line can bring its own prefix pool and pause; otherwise the emotion's, otherwise no prefix
                prefixes = [""] if recorded else line.get("prefixes", emo.get("prefixes", [""]))
                named = not recorded and ("prefixes" in emo or "prefixes" in line)
                pause_ms = float(line.get("prefix_pause_ms", emo.get("prefix_pause_ms", 220)))
                text = spoken_text((line.get("text_for") or {}).get(engname, line["text"]), emo)
                base_parts = split_events(text, cfg["event"])  # speech and radio events ({beep}, {squelch}, ...)
                cut = resolve_cut(line, text, recorded, emo) if line.get("cut") else None
                # a line cut off mid-word has no end to bend, so it is made once, flat
                inflections = ["flat"] if cut else line.get("inflections", emo.get("inflections", meta["inflections"]))
                for pname in line.get("profiles", list(profiles)):
                    prof = profiles[pname]
                    if "emotions" in prof and ename not in prof["emotions"]:
                        continue  # not in this speaker's character (a robot never sounds bored)
                    voice = profile_voice(prof, engname, engine.kind)
                    if voice is None and not recorded:
                        notes.add(f"skip {engname}: profile {pname} has no voice for it (add `voices: {{{engname}: ...}}`)")
                        continue
                    opts = engine_options(engname, prof, emo, line)
                    if recorded:
                        takes = [(i, 1.0, rel) for i, rel in enumerate(line.get("samples", []), start=1)]
                        if not takes:
                            notes.add(f"skip {engname}: line {line['id']} lists no `samples`")
                    else:
                        takes = [(i, float(s), None) for i, s in enumerate(line.get("speeds", prof["speeds"]), start=1)]
                    # --only/--profile/--engine limit what is synthesised; the manifest and review page cover every clip
                    wanted = ((not args.only or line["id"] in args.only) and (not args.profile or pname in args.profile)
                              and (not args.engine or engname in args.engine))
                    for take, speed, sample in takes:
                        for prefix in prefixes:
                            prefix_text = engine.render(prefix) if prefix else ""
                            for inflection in inflections:
                                rendered = render_parts(base_parts, inflection, mode, engine, sample)
                                if prefix_text is None or rendered is None:
                                    notes.add(f"skip {engname}: {line['id']}.{ename}"
                                              + (f" with {prefix!r}" if prefix else "") + " uses a sound it cannot voice")
                                    continue
                                parts = [line["id"], ename] + ([slug(prefix)] if named else [])
                                name = ".".join(parts + [engname, pname, inflection, str(take)]) + f".{fmt}"
                                # Each recording draws its own tempo from a range around the centre (profile speed x
                                # emotion speed), so repeats of a line are not metronomic. The draw comes from the clip's
                                # name, so a rerun makes the same clip. An engine with no speed control of its own is
                                # stretched afterwards (`tempo: "stretch"`); its `speed` then only varies the take.
                                jitter = float(line.get("tempo_jitter", emo.get("tempo_jitter", meta["tempo_jitter"])))
                                draw = int(hashlib.sha256(name.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF * 2.0 - 1.0
                                emo_speed = float(emo.get("speed", 1.0)) * (1.0 + jitter * draw)
                                if recorded:
                                    tempo, rate = 1.0, 1.0
                                elif engine.cfg.get("tempo") == "stretch":
                                    tempo, rate = round(speed, 4), round(emo_speed, 4)
                                else:
                                    tempo, rate = round(speed * emo_speed, 4), 1.0
                                dname = line.get("dropout", emo.get("dropout"))
                                payload = {
                                    "engine": engname, "engine_cfg": engine.fingerprint(), "voice": voice, "options": opts,
                                    "text": " ".join(r[1] if r[0] == "speech" else "{" + r[1] + "}" for r in rendered),
                                    "prefix": prefix_text, "pause_ms": pause_ms if prefix_text else 0,
                                    "speed": tempo, "inflection": inflection, "mode": mode,
                                    "radio": prof.get("radio", "none"),
                                    "radio_cfg": cfg["radio"].get(prof.get("radio", "none")),
                                    "peak_db": meta["peak_db"], "format": fmt,
                                }
                                if rate != 1.0:
                                    payload["rate"] = rate
                                if dname:
                                    payload["dropout"] = cfg["dropout"][dname]
                                if mode == "pitch" and inflection != "flat" and not cut:
                                    # the bend's settings only matter to clips that are bent, so tuning them does not
                                    # regenerate every flat or cut-off clip (the slow engines' clips included)
                                    payload.update({"semis": semis, "inflect_ms": meta["inflect_ms"],
                                                    "inflect_hold_ms": meta["inflect_hold_ms"], "voiced_db": meta["voiced_db"]})
                                if cut:  # only when set, so clips without a cut keep their cache keys
                                    payload["cut"] = cut
                                    payload["voiced_db"] = meta["voiced_db"]  # where the cut lands depends on it
                                used = sorted({r[1] for r in rendered if r[0] == "event"})
                                if used:  # likewise for radio events
                                    payload["events"] = {n: cfg["event"][n] for n in used}
                                if recorded:  # a replaced recording must regenerate
                                    p = eng_mod.SampleEngine.path(sample)
                                    payload["sample_sha"] = hashlib.sha256(p.read_bytes()).hexdigest()[:16] if p.exists() else None
                                key = cache_key(payload)
                                path = out / name
                                if not wanted and not path.exists():
                                    continue  # never generated: leave it out of the manifest rather than list a missing file
                                specs.append({
                                    "name": name, "path": path, "key": key, "wanted": wanted, "engine": engname,
                                    "line": line["id"], "emotion": ename, "profile": pname, "inflection": inflection,
                                    "take": take, "prefix": prefix, "mode": mode, "semis": semis, "pause_ms": pause_ms,
                                    "radio": prof.get("radio", "none"), "cut": cut,
                                    "rate": rate, "dropout": cfg["dropout"][dname] if dname else None,
                                    "parts": [("speech", Job(r[1], voice, tempo, opts), r[2]) if r[0] == "speech" else r
                                              for r in rendered],
                                    "prefix_job": Job(prefix_text, voice, tempo, opts) if prefix_text else None,
                                    "tags": expand_tags(line["tags"], pname), "text": line["text"],
                                })
    return specs


# --------------------------------------------------------------------------------------------------------------
def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", type=Path, default=HERE / "voices.yaml")
    ap.add_argument("--out", type=Path, default=HERE / "out")
    ap.add_argument("--only", action="append", default=[], help="only this line id (repeatable)")
    ap.add_argument("--profile", action="append", default=[], help="only this profile (repeatable)")
    ap.add_argument("--engine", action="append", default=[], help="only this engine (repeatable)")
    ap.add_argument("--force", action="store_true", help="regenerate clips even if unchanged")
    ap.add_argument("--list-voices", action="store_true", help="print the Kokoro voice ids and exit")
    args = ap.parse_args()

    try:
        if args.list_voices:
            print("\n".join(eng_mod.KokoroEngine("kokoro", {}, {}).voice_ids()))
            return 0
        return run(args)
    except EngineError as e:
        sys.exit(str(e))


def run(args) -> int:
    cfg = load_config(args.config)
    meta, fmt = cfg["meta"], cfg["meta"]["format"]
    args.out.mkdir(parents=True, exist_ok=True)
    index_path = args.out / "clips.json"
    try:
        index = json.loads(index_path.read_text(encoding="utf8"))
    except (OSError, ValueError):
        index = {}

    instances: dict = {}

    def get_engine(name: str):
        if name not in instances:
            instances[name] = eng_mod.make_engine(name, cfg["engine"], meta)
        return instances[name]

    notes: set = set()
    specs = plan_clips(cfg, get_engine, args, args.out, index, notes)
    pending = [s for s in specs if s["wanted"] and (args.force or not s["path"].exists() or index.get(s["name"]) != s["key"])]
    skipped = sum(1 for s in specs if s["wanted"]) - len(pending)
    for n in sorted(notes):
        print(f"  {n}")

    # Synthesis, one engine at a time, each unique segment once (a prefix shared by many clips is made once)
    segments: dict = {}
    for engname in dict.fromkeys(s["engine"] for s in pending):
        mine = [s for s in pending if s["engine"] == engname]
        unique: dict = {}
        for s in mine:
            for job in [s["prefix_job"]] + [p[1] for p in s["parts"] if p[0] == "speech"]:
                if job is not None:
                    unique.setdefault(job.key(), job)
        print(f"{engname}: {len(unique)} segments for {len(mine)} clips")
        for k, audio in zip(unique, get_engine(engname).synthesize(list(unique.values()))):
            segments[k] = trim(audio)
    for s in pending:
        audio = assemble(s, segments, cfg)
        write(s["path"], audio, fmt)
        index[s["name"]] = s["key"]
        cut_note = f"  (cut at {s['cut_at_s']:.2f}s)" if s.get("cut_at_s") is not None else ""
        print(f"  {s['name']:<64} {len(audio) / SAMPLE_RATE:.2f}s{cut_note}")

    if not args.only and not args.profile and not args.engine:  # a full run: drop clips that no longer exist
        keep = {s["name"] for s in specs} | {"clips.json", "review.html", "sound_manifest.fragment.json"}
        for f in args.out.iterdir():
            if f.is_file() and f.name not in keep and f.suffix in (".mp3", ".ogg", ".wav"):
                f.unlink()
                index.pop(f.name, None)

    manifest = []
    for s in specs:
        label = f"{s['emotion']}, {s['engine']}, {s['profile']}, {s['inflection']} {s['take']}"
        manifest.append({
            "filename": f"sound/voice-{s['name']}",
            "name": f"Voice: {s['text']} ({label}" + (f", \u201c{s['prefix']}\u201d" if s["prefix"] else "") + ")",
            # An engine's own `author`, `license` and `url` override meta's (each model has its own licence).
            "author": cfg["engine"].get(s["engine"], {}).get("author", meta.get("author", "")),
            "license": cfg["engine"].get(s["engine"], {}).get("license", meta.get("license", "")),
            "url": cfg["engine"].get(s["engine"], {}).get("url", meta.get("url", "")),
            "tags": s["tags"],
            "volume": meta.get("volume", 1.0),
            "pitchVariance": meta.get("pitchVariance", 0),
        })
    write_review_page(args.out / "review.html", cfg, specs)
    index_path.write_text(json.dumps(index, indent=2, sort_keys=True) + "\n", encoding="utf8")
    (args.out / "sound_manifest.fragment.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf8")
    print(f"{len(pending)} made, {skipped} unchanged; {len(manifest)} manifest entries in "
          f"{args.out / 'sound_manifest.fragment.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
