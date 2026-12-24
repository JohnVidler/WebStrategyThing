#!/usr/bin/env python
"""Engine worker for Chatterbox Turbo (350M, MIT, CPU). Run by generate.py as `python chatterbox_worker.py jobs.json`
inside tools/voice/.venv-chatterbox (see README.md, "Chatterbox"). The job protocol is documented in tone.py.

Voice: "default" is the model's built-in voice; anything else is a reference recording (more than 5 seconds, relative
to tools/voice/) that the voice is cloned from. `make_refs.py` makes references from the Kokoro voices.

Options (per profile, emotion or line, under `options: {chatterbox: {...}}`): temperature (0.8), top_p (0.95),
top_k (1000), repetition_penalty (1.2), seed. Turbo ignores exaggeration and cfg_weight, and has no speed control: the
job's `speed` only changes the random seed, so a profile that lists several `speeds` gets several different takes.
Sampling is seeded from the job (or from `seed`), so a rerun of the same job gives the same audio.
Tags such as [groan] and [laugh] go straight in the text; the engine's `tags` map in voices.yaml writes them.
"""
import hashlib
import json
import os
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
import torch  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent  # tools/voice/

spec = json.load(open(sys.argv[1], encoding="utf8"))
cfg = spec["config"]
torch.set_num_threads(int(cfg.get("threads", os.cpu_count() or 4)))

import librosa  # noqa: E402

# chatterbox-tts 0.1.7 expects float32 audio throughout. With the newer numpy/librosa that Python 3.14 installs,
# librosa.resample returns float64 and preparing a reference recording fails ("expected Double but found Float").
_resample = librosa.resample
librosa.resample = lambda *a, **k: np.asarray(_resample(*a, **k), dtype=np.float32)

from chatterbox.tts_turbo import ChatterboxTurboTTS  # noqa: E402

model = ChatterboxTurboTTS.from_pretrained(device=cfg.get("device", "cpu"))
builtin = model.conds
voices = {"default": builtin}


def conditionals_for(voice):
    """The voice's conditionals, prepared once per reference recording."""
    key = voice or "default"
    if key not in voices:
        ref = Path(key) if Path(key).is_absolute() else ROOT / key
        if not ref.exists():
            sys.exit(f"chatterbox: reference recording {ref} does not exist (run make_refs.py?)")
        model.prepare_conditionals(str(ref))
        voices[key] = model.conds
    return voices[key]


for n, job in enumerate(spec["jobs"], start=1):
    opts = job.get("options") or {}
    model.conds = conditionals_for(job.get("voice"))
    seed = opts.get("seed")
    if seed is None:
        seed = int(hashlib.sha256(json.dumps([job["text"], job.get("voice"), job["speed"]]).encode()).hexdigest()[:8], 16)
    torch.manual_seed(int(seed))
    wav = model.generate(
        job["text"],
        temperature=float(opts.get("temperature", 0.8)),
        top_p=float(opts.get("top_p", 0.95)),
        top_k=int(opts.get("top_k", 1000)),
        repetition_penalty=float(opts.get("repetition_penalty", 1.2)),
    )
    audio = wav.squeeze(0).detach().cpu().numpy().astype(np.float32)
    sf.write(job["out"], audio, model.sr, subtype="PCM_16")
    print(f"chatterbox {n}/{len(spec['jobs'])}: {job['text'][:50]!r} -> {len(audio) / model.sr:.2f}s", flush=True)
