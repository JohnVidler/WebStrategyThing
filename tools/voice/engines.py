"""Speech engines for generate.py: each turns (text, voice, speed, options) into mono audio at 24 kHz.

There are three kinds, picked by `type` in an `[engine.NAME]` table of voices.toml (a built-in kind needs no table):

  kokoro   Kokoro-82M in this process. Good calm read speech; cannot voice sighs, groans or shouting.
  sample   Pre-recorded files (a recording of yourself, or a CC0 library). The "text" is a file name.
  exec     Any other engine, run as a worker script in its own Python environment (so Orpheus, Chatterbox and the
           like can bring their own torch). generate.py writes a jobs file and runs `command... jobs.json`; see
           README.md ("Adding an engine") for the contract and workers/tone.py for a minimal example.

Sounds that only some engines can make are written once, in the line text, as `{groan}`, `{sigh}` and so on. Each
engine maps them to its own markup (`tags = { groan = "<groan>" }`); an engine with no mapping for a tag either skips
the clip (the default, `on_unsupported = "skip"`) or says the line without it (`"strip"`).
"""
from __future__ import annotations

import json
import math
import re
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

HERE = Path(__file__).resolve().parent
SAMPLE_RATE = 24000
BUILTIN = ("kokoro", "sample")  # engine kinds that work with no [engine.*] table
TAG = re.compile(r"\{(\w+)\}")


class EngineError(Exception):
    """A problem with an engine that the user can fix (missing model, bad voice, worker failed)."""


@dataclass
class Job:
    text: str            # already tag-rendered for this engine; for `sample`, the file path
    voice: str | None
    speed: float
    options: dict = field(default_factory=dict)

    def key(self) -> tuple:
        return (self.text, self.voice, self.speed, json.dumps(self.options, sort_keys=True))


def to_mono_24k(data: np.ndarray, rate: int) -> np.ndarray:
    data = np.asarray(data, dtype=np.float64)
    if data.ndim > 1:
        data = data.mean(axis=1)
    if rate != SAMPLE_RATE:
        g = math.gcd(rate, SAMPLE_RATE)
        data = signal.resample_poly(data, SAMPLE_RATE // g, rate // g)
    return data


class Engine:
    kind = ""

    def __init__(self, name: str, cfg: dict, meta: dict):
        self.name, self.cfg, self.meta = name, cfg, meta
        self.tags: dict = dict(cfg.get("tags", {}))
        self.on_unsupported: str = cfg.get("on_unsupported", "skip")
        if self.on_unsupported not in ("skip", "strip"):
            raise EngineError(f"engine.{name}.on_unsupported must be skip or strip")

    def render(self, text: str) -> str | None:
        """Swap `{tag}` markers for this engine's markup. None means the engine cannot say this text: skip the clip."""
        if self.on_unsupported == "skip" and any(t not in self.tags for t in TAG.findall(text)):
            return None
        out = TAG.sub(lambda m: self.tags.get(m.group(1), ""), text)
        out = re.sub(r"\s+", " ", out).strip()
        return out or None

    def fingerprint(self) -> dict:
        """What about this engine changes its audio (goes into each clip's cache key)."""
        # not `tags`, `on_unsupported` or the credit (`author`, `license`, `url`): they only decide what text the engine is given, and that is in the key already
        return {k: v for k, v in self.cfg.items() if k not in ("command", "timeout_s", "tags", "on_unsupported", "author", "license", "url")}

    def synthesize(self, jobs: list[Job]) -> list[np.ndarray]:
        raise NotImplementedError


class KokoroEngine(Engine):
    kind = "kokoro"

    def __init__(self, name: str, cfg: dict, meta: dict):
        super().__init__(name, cfg, meta)
        self.model = HERE / cfg.get("model", "models/kokoro-v1.0.onnx")
        self.voices_file = HERE / cfg.get("voices_file", "models/voices-v1.0.bin")
        self.language = cfg.get("language", meta.get("language", "en-us"))
        self._k = None

    def fingerprint(self) -> dict:
        return {**super().fingerprint(), "language": self.language}

    def kokoro(self):
        if self._k is None:
            for f in (self.model, self.voices_file):
                if not f.exists():
                    raise EngineError(f"missing {f}; see tools/voice/README.md for the download step")
            from kokoro_onnx import Kokoro  # imported late: it is slow to import, and not every run needs it
            self._k = Kokoro(str(self.model), str(self.voices_file))
        return self._k

    def voice_ids(self) -> list[str]:
        return sorted(self.kokoro().get_voices())

    def synthesize(self, jobs: list[Job]) -> list[np.ndarray]:
        k, known = self.kokoro(), set(self.kokoro().get_voices())
        out = []
        for j in jobs:
            if j.voice not in known:
                raise EngineError(f"engine {self.name}: Kokoro has no voice {j.voice!r} (try --list-voices)")
            samples, _ = k.create(j.text, voice=j.voice, speed=j.speed, lang=self.language)
            out.append(np.asarray(samples, dtype=np.float64))
        return out


class SampleEngine(Engine):
    """Recorded files. A line's `samples` list gives the files (relative to tools/voice/ or absolute)."""
    kind = "sample"

    def render(self, text: str) -> str | None:
        return text

    @staticmethod
    def path(rel: str) -> Path:
        p = Path(rel)
        return p if p.is_absolute() else HERE / p

    def synthesize(self, jobs: list[Job]) -> list[np.ndarray]:
        out = []
        for j in jobs:
            p = self.path(j.text)
            if not p.exists():
                raise EngineError(f"engine {self.name}: sample file {p} does not exist")
            data, rate = sf.read(p, always_2d=True)
            out.append(to_mono_24k(data, rate))
        return out


class ExecEngine(Engine):
    kind = "exec"

    def __init__(self, name: str, cfg: dict, meta: dict):
        super().__init__(name, cfg, meta)
        if not cfg.get("command"):
            raise EngineError(f"engine.{name} has type = \"exec\" and needs `command`")
        self.command = [self._resolve(str(p)) for p in cfg["command"]]
        self.timeout = float(cfg.get("timeout_s", 3600))

    @staticmethod
    def _resolve(part: str) -> str:
        """A command part that names a file under tools/voice/ (a venv's python, a worker script) is made absolute."""
        local = HERE / part
        return str(local) if not Path(part).is_absolute() and local.exists() else part

    def synthesize(self, jobs: list[Job]) -> list[np.ndarray]:
        with tempfile.TemporaryDirectory(prefix="voice-") as tmp_name:
            tmp = Path(tmp_name)
            outs = [tmp / f"{i}.wav" for i in range(len(jobs))]
            spec = {
                "engine": self.name,
                "sample_rate": SAMPLE_RATE,
                "config": {k: v for k, v in self.cfg.items() if k != "command"},
                "jobs": [{"id": i, "text": j.text, "voice": j.voice, "speed": j.speed, "options": j.options,
                          "out": str(outs[i])} for i, j in enumerate(jobs)],
            }
            jobs_file = tmp / "jobs.json"
            jobs_file.write_text(json.dumps(spec), encoding="utf8")
            try:
                r = subprocess.run([*self.command, str(jobs_file)], cwd=HERE, timeout=self.timeout)
            except (OSError, subprocess.TimeoutExpired) as e:
                raise EngineError(f"engine {self.name}: could not run {self.command[0]!r}: {e}") from e
            if r.returncode != 0:
                raise EngineError(f"engine {self.name}: worker exited with status {r.returncode}")
            results = []
            for i, o in enumerate(outs):
                if not o.exists():
                    raise EngineError(f"engine {self.name}: worker wrote nothing for job {i} ({jobs[i].text!r})")
                data, rate = sf.read(o, always_2d=True)
                results.append(to_mono_24k(data, rate))
            return results


def make_engine(name: str, tables: dict, meta: dict) -> Engine:
    cfg = tables.get(name, {})
    kind = cfg.get("type", name)
    if kind == "kokoro":
        return KokoroEngine(name, cfg, meta)
    if kind == "sample":
        return SampleEngine(name, cfg, meta)
    if kind == "exec":
        return ExecEngine(name, cfg, meta)
    raise EngineError(f"engine {name!r} is not defined: add [engine.{name}] with type = \"exec\" and a command "
                      f"(built-in engines: {', '.join(BUILTIN)})")
