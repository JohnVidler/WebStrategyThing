#!/usr/bin/env python
"""Engine worker for Qwen3-TTS VoiceDesign (1.7B, Apache 2.0, Apple Silicon). Run by generate.py as
`python qwen_worker.py jobs.json` inside tools/voice/.venv-qwen (see README.md, "Qwen3-TTS"). The job protocol is
documented in tone.py.

Voice: a description of the speaker in plain words. Options: `mood` (how this line is said, in words) and `seed` (which
take). The same words, description, mood and seed give the same audio. The job's `speed` is ignored: ask for pace in
the mood.

Finished takes are kept in out/qwen-cache (safe to delete), so a run that was stopped goes on where it was, and the take
that is chosen need not be made twice.
"""
import hashlib
import json
import os
import shutil
import sys
import warnings
from pathlib import Path

os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parent.parent / "models" / "hf"))
warnings.filterwarnings("ignore")
import mlx.core as mx  # noqa: E402
import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
from mlx_audio.tts.utils import load_model  # noqa: E402

spec = json.load(open(sys.argv[1], encoding="utf8"))
MODEL = spec["config"].get("model", "mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16")
CACHE = Path(__file__).resolve().parent.parent / "out" / "qwen-cache"
CACHE.mkdir(parents=True, exist_ok=True)
model = None
for n, job in enumerate(spec["jobs"], start=1):
    opts = job.get("options") or {}
    seed, instruct = int(opts.get("seed", 1)), f"{job['voice']} {opts.get('mood', '')}".strip()
    kept = CACHE / (hashlib.sha256(json.dumps([MODEL, job["text"], instruct, seed]).encode()).hexdigest()[:24] + ".wav")
    if kept.is_file():
        shutil.copyfile(kept, job["out"])
        continue
    model = model or load_model(MODEL)
    mx.random.seed(seed)
    made = list(model.generate_voice_design(text=job["text"], language="English", instruct=instruct))
    audio = np.concatenate([np.array(r.audio.astype(mx.float32)).reshape(-1) for r in made])
    sf.write(job["out"], audio, made[0].sample_rate, subtype="PCM_16")
    part = kept.with_suffix(".part")
    shutil.copyfile(job["out"], part)
    part.replace(kept)
    print(f"qwen {n}/{len(spec['jobs'])}: {job['text'][:50]!r} -> {len(audio) / made[0].sample_rate:.2f}s", flush=True)
