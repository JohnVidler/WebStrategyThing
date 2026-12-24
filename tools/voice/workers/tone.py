#!/usr/bin/env python
"""A stand-in engine worker: writes a short tone per job instead of speech. Used to test the `exec` protocol
(test_generate.py) and as the smallest possible example of a worker. Run as `python tone.py jobs.json`.

The contract every worker follows:
  - argv[1] is a JSON file: {"engine", "sample_rate", "config": {the engine's table}, "jobs": [...]}
  - each job is {"id", "text", "voice", "speed", "options", "out"}: write the audio for it to `out` as a WAV file
    (mono or stereo, any sample rate; generate.py resamples), then move on to the next job
  - load the model once, then loop over all jobs (a run may have dozens)
  - exit with status 0 only if every job was written; print problems to stderr and exit non-zero otherwise
"""
import json
import sys

import numpy as np
import soundfile as sf

spec = json.load(open(sys.argv[1], encoding="utf8"))
rate = int(spec["sample_rate"])
for job in spec["jobs"]:
    seconds = 0.25 + 0.05 * len(job["text"].split())
    t = np.arange(int(rate * seconds)) / rate
    freq = float(job["options"].get("freq", 180 + 15 * len(job["text"]))) * float(job["speed"])
    audio = 0.5 * np.sin(2 * np.pi * freq * t) * np.exp(-3 * t / seconds)
    sf.write(job["out"], audio.astype(np.float32), rate, subtype="PCM_16")
