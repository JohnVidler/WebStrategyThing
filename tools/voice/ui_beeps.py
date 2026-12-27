#!/usr/bin/env python
"""Make the interface beeps in assets/core/sound/ui/ with the radio-event synthesiser of generate.py.

    tools/voice/.venv/bin/python tools/voice/ui_beeps.py      (Scripts/python on Windows)

WAV, not MP3: the files are tiny and an MP3 encoder pads the start, which would delay every click.
The manifest entries in assets/core/sound/sound_manifest.json are written by hand.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from generate import SAMPLE_RATE, make_event

OUT = Path(__file__).resolve().parent.parent.parent / "assets" / "core" / "sound" / "ui"
PEAK = 0.5  # the files' loudest sample; each tag's loudness is its manifest `volume`


def tones(ms: float, *freqs: float, gap_ms: float = 0) -> dict:
    return {"kind": "beep", "freqs_hz": list(freqs), "ms": ms, "gap_ms": gap_ms}


def glide(ms: float, f0: float, f1: float) -> dict:
    return {"kind": "sweep", "f0_hz": f0, "f1_hz": f1, "ms": ms}


BEEPS = {
    "click": tones(35, 1200),
    "hover": tones(16, 2000),
    "select": tones(30, 1600),
    "tick": tones(14, 2400),
    "confirm": tones(55, 880, 1320, gap_ms=15),
    "cancel": tones(55, 880, 587, gap_ms=15),
    "error": tones(90, 311, 311, gap_ms=45),
    "toggle-on": glide(60, 700, 1400),
    "toggle-off": glide(60, 1400, 700),
    "open": glide(95, 420, 1050),
    "close": glide(95, 1050, 420),
    "notify": tones(80, 1047, 1568, gap_ms=30),
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(0)  # only noise events draw from it; these are pure tones
    for name, event in BEEPS.items():
        audio = make_event({**event, "level_db": 0, "pad_ms": 0}, rng, PEAK)
        sf.write(OUT / f"{name}.wav", audio, SAMPLE_RATE, subtype="PCM_16")
        print(f"ui/{name}.wav  {1000 * audio.size / SAMPLE_RATE:.0f} ms")


if __name__ == "__main__":
    main()
