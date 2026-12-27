#!/usr/bin/env python
"""Measures recordings for pick_takes.py: a fingerprint of the speaker (Chatterbox's voice encoder), pitch and length.
Runs in .venv-chatterbox: `python likeness_worker.py in.json out.json`, where in.json is a list of audio files."""
import json
import os
import sys
import warnings
from pathlib import Path

os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parent.parent / "models" / "hf"))
warnings.filterwarnings("ignore")
import librosa  # noqa: E402
import numpy as np  # noqa: E402
from chatterbox.models.voice_encoder import VoiceEncoder  # noqa: E402
from huggingface_hub import hf_hub_download  # noqa: E402
from safetensors.torch import load_file  # noqa: E402

encoder = VoiceEncoder()
encoder.load_state_dict(load_file(hf_hub_download("ResembleAI/chatterbox-turbo", "ve.safetensors")))
encoder.eval()
out = {}
for f in json.load(open(sys.argv[1], encoding="utf8")):
    y, _ = librosa.load(f, sr=16000)
    e = encoder.embeds_from_wavs([y], sample_rate=16000)[0]
    pitch, voiced, _ = librosa.pyin(y, fmin=55, fmax=600, sr=16000)
    pitch = pitch[voiced]
    out[f] = {"voice": [float(x) for x in e / np.linalg.norm(e)], "seconds": len(y) / 16000,
              "hz": float(np.median(pitch)) if pitch.size else 0.0}
json.dump(out, open(sys.argv[2], "w", encoding="utf8"))
