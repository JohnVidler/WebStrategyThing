#!/usr/bin/env python
"""Make reference recordings for voice-cloning engines (Chatterbox) from the Kokoro voices, so each profile keeps its
own character on every engine without needing anyone's real voice. Writes refs/<kokoro voice>.wav (about 20 s of
calm speech, no radio filter). Needs the Kokoro venv:

    tools/voice/.venv/Scripts/python tools/voice/make_refs.py [--config voices.yaml]

Then give each profile `voices: { chatterbox: "refs/<voice>.wav" }` in voices.yaml. The recordings are generated
audio (Kokoro, Apache 2.0), are git-ignored and are rebuilt by this script.
"""
import argparse
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

import engines
import generate

# Plain, even speech with a mix of statements and short commands: enough for a clone to pick up the voice's timbre.
PASSAGE = (
    "Squad leader, this is the forward unit. We have reached the ridge and the road ahead is clear. "
    "Moving to the next position now. Hold the line, keep your heads down, and wait for my signal. "
    "Understood. Orders received, and we are on our way."
)

ap = argparse.ArgumentParser()
ap.add_argument("--config", type=Path, default=generate.HERE / "voices.yaml")
args = ap.parse_args()
cfg = generate.load_config(args.config)
kokoro = engines.KokoroEngine("kokoro", cfg["engine"].get("kokoro", {}), cfg["meta"])
out_dir = generate.HERE / "refs"
out_dir.mkdir(exist_ok=True)
for name, prof in cfg["profile"].items():
    voice = generate.profile_voice(prof, "kokoro", "kokoro")
    if not voice:
        continue
    audio = kokoro.synthesize([engines.Job(PASSAGE, voice, 1.0)])[0]
    sf.write(out_dir / f"{voice}.wav", generate.finish(audio, -3.0), generate.SAMPLE_RATE, subtype="PCM_16")
    print(f"refs/{voice}.wav  ({len(audio) / generate.SAMPLE_RATE:.1f}s, profile {name})")
