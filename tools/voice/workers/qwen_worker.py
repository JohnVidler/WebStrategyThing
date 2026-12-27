#!/usr/bin/env python
"""Engine worker for Qwen3-TTS VoiceDesign (1.7B, Apache 2.0, Apple Silicon). Run by generate.py as
`python qwen_worker.py jobs.json` inside tools/voice/.venv-qwen (see README.md, "Qwen3-TTS"). The job protocol is
documented in tone.py.

Voice: a description of the speaker in plain words. Options: `mood` (how this line is said, in words) and `seed` (which
take). The same words, description, mood and seed give the same audio. The job's `speed` is ignored: ask for pace in
the mood.
"""
import json
import os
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
model = load_model(spec["config"].get("model", "mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16"))
for n, job in enumerate(spec["jobs"], start=1):
    opts = job.get("options") or {}
    mx.random.seed(int(opts.get("seed", 1)))
    made = list(model.generate_voice_design(text=job["text"], language="English",
                                            instruct=f"{job['voice']} {opts.get('mood', '')}".strip()))
    audio = np.concatenate([np.array(r.audio.astype(mx.float32)).reshape(-1) for r in made])
    sf.write(job["out"], audio, made[0].sample_rate, subtype="PCM_16")
    print(f"qwen {n}/{len(spec['jobs'])}: {job['text'][:50]!r} -> {len(audio) / made[0].sample_rate:.2f}s", flush=True)
