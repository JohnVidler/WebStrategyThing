#!/usr/bin/env python
"""Writes down the words heard in recordings (Whisper small.en, Apache 2.0), for pick_takes.py. Runs in .venv-qwen:
`python hear_worker.py in.json out.json`, where in.json is a list of audio files and out.json gets {file: words}."""
import json
import os
import sys
import warnings
from pathlib import Path

os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parent.parent / "models" / "hf"))
warnings.filterwarnings("ignore")
from mlx_audio.stt.utils import load_model  # noqa: E402

model = load_model("mlx-community/whisper-small.en-asr-fp16")
files = json.load(open(sys.argv[1], encoding="utf8"))
json.dump({f: model.generate(f).text.strip() for f in files}, open(sys.argv[2], "w", encoding="utf8"))
