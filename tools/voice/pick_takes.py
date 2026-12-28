#!/usr/bin/env python3
"""Chooses which take of each tutorial line to use, for voices that change a little from take to take (Qwen3-TTS).

A person has approved a few takes of every character (`approved` in tutorial_takes.json; their words need not be in the tutorial any more). For any other line, several
takes are made and the best is kept: all the words are heard, the speaker is the one in the approved takes, and the
pitch is in their range. Only the take's number (`seed`) is stored, as that makes the same recording again. tutorial.py calls this for
the lines that have no take, or whose words, voice or mood have changed; delete a line's entry to choose again.
"""
from __future__ import annotations

import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

import engines

HERE = Path(__file__).resolve().parent
FILE = HERE / "tutorial_takes.json"
ROUNDS = ((1, 2, 3, 4), (5, 6, 7, 8, 9, 10))  # the second only for lines the first gave nothing good for
GOOD = 0.70        # likeness to the approved takes (1 = the same) at which a take is good enough
PITCH_ROOM = 2.0   # semitones outside the approved takes' pitch before it counts against a take
CHUNK = 80         # lines chosen between saves, so a long run that is stopped keeps most of its work
NOISES = {"hmm", "hm", "mm", "uh", "um", "ugh", "ah", "aah", "ow"}  # sounds no two listeners spell alike: not counted
NUMBERS = {str(i): w for i, w in enumerate("zero one two three four five six seven eight nine ten".split())}


def words(text: str) -> list[str]:
    text = re.sub(r"[-\u2010-\u2015]", " ", text.lower().replace("\u2019", "'"))
    return [NUMBERS.get(w, w).replace("'", "") for w in re.findall(r"[a-z0-9']+", text) if w not in NOISES]


def misheard(text: str, heard: str) -> float:
    """How many of the words are wrong, missing or extra, as a share of the line's words."""
    a, b = "".join(words(text)), "".join(words(heard))  # letters, so "any more" and "anymore" are the same
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, start=1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, start=1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1] / max(1, len(a))


def judge(text: str, take: dict, approved: list[dict]) -> dict:
    """A take's measurements and score against the approved takes of its character."""
    like = sorted((float(np.dot(take["voice"], a["voice"])) for a in approved), reverse=True)
    likeness = sum(like[:2]) / len(like[:2])
    lo, hi = min(a["hz"] for a in approved), max(a["hz"] for a in approved)
    off = max(0.0, 12 * math.log2(take["hz"] / hi), 12 * math.log2(lo / take["hz"])) if take["hz"] else 12.0
    off = max(0.0, off - PITCH_ROOM)
    wrong = misheard(text, take["heard"])
    slow = max(0.0, take["seconds"] - (1.5 + len(text) / 9))  # a long silence, or words that are not in the line
    return {"likeness": round(likeness, 3), "off": round(off, 1), "wrong": round(wrong, 2), "heard": take["heard"],
            "good": likeness >= GOOD and off == 0 and wrong <= 0.08 and slow == 0,
            "score": likeness - 0.03 * off - 1.5 * max(0.0, wrong - 0.08) - 0.1 * slow}


def measure(files: list[str]) -> dict:
    with tempfile.TemporaryDirectory(prefix="takes-") as tmp:
        todo = Path(tmp) / "in.json"
        todo.write_text(json.dumps(files), encoding="utf8")
        runs = [(".venv-chatterbox", "likeness_worker.py", Path(tmp) / "a.json"), (".venv-qwen", "hear_worker.py", Path(tmp) / "b.json")]
        jobs = [subprocess.Popen([str(HERE / venv / "bin" / "python"), str(HERE / "workers" / worker), str(todo), str(out)],
                                 stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL) for venv, worker, out in runs]
        if any([j.wait() for j in jobs]):  # a list, so both have finished
            sys.exit("could not measure the takes; run workers/likeness_worker.py and workers/hear_worker.py by hand to see why")
        a, b = (json.loads(out.read_text(encoding="utf8")) for *_, out in runs)
    return {f: {**a[f], "heard": b[f]} for f in files}


def pick(lines: list[dict], engine: engines.Engine, out: Path, file: Path = FILE, rounds=ROUNDS) -> dict:
    """The takes of `lines` ({id, who, text, voice, mood}), choosing those that are missing or out of date. `file` keeps
    them, with the approved ones. A line's `offset` is added to the numbers of its takes, for a second take of the same words."""
    kept = json.loads(file.read_text(encoding="utf8"))
    takes = kept["lines"]
    by_id = {n["id"]: n for n in lines}

    def same(n: dict) -> bool:
        t = takes.get(n["id"])
        return bool(t) and all(t[k] == n[k] for k in ("text", "voice", "mood")) and t.get("say") == n.get("say")

    todo = [n for n in lines if not same(n)]
    if not todo:
        return takes
    out.mkdir(parents=True, exist_ok=True)

    def path(n: dict, seed: int) -> str:
        return str(out / f"{n['id']}.{seed}.wav")

    def record(wanted: list[tuple[dict, int]]) -> dict:
        audio = engine.synthesize([engines.Job(n.get("say") or n["text"], n["voice"], 1.0, {"mood": n["mood"], "seed": s}) for n, s in wanted])
        for (n, s), a in zip(wanted, audio):
            sf.write(path(n, s), a, engines.SAMPLE_RATE)
        return measure([path(n, s) for n, s in wanted])

    whos = {n["who"] for n in todo}
    examples = [({**t, "who": who, "id": f"approved-{who}-{i}"}, t["seed"])
                for who in sorted(whos) for i, t in enumerate(kept["approved"].get(who, []))]
    missing = whos - {n["who"] for n, _ in examples}
    if missing:
        sys.exit(f"no approved takes for {', '.join(sorted(missing))} in {file.name}: a person has to choose a few first")
    measured = record(examples)
    approved: dict = {}
    for n, s in examples:
        approved.setdefault(n["who"], []).append(measured[path(n, s)])
    results: dict = {}
    for at in range(0, len(todo), CHUNK):
        chunk = todo[at:at + CHUNK]
        for seeds in rounds:
            left = [n for n in chunk if not any(r["good"] for r in results.get(n["id"], {}).values())]
            if not left:
                break
            tries = [(n, s + n.get("offset", 0)) for n in left for s in seeds]
            measured = record(tries)
            for n, s in tries:
                results.setdefault(n["id"], {})[s] = judge(n["text"], measured[path(n, s)], approved[n["who"]])
        for n in chunk:
            tried = results[n["id"]]
            seed = max(tried, key=lambda s: (tried[s]["good"], tried[s]["score"]))
            takes[n["id"]] = {"who": n["who"], "text": n["text"], "voice": n["voice"], "mood": n["mood"], "seed": seed,
                              **({"say": n["say"]} if n.get("say") else {})}
            if not tried[seed]["good"]:
                print(f"  listen to {n['id']}: {tried[seed]}")
        takes = {i: takes[i] for i in by_id if i in takes}
        file.write_text(json.dumps({"approved": kept["approved"], "lines": takes}, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
        (out / "results.json").write_text(json.dumps(results, indent=1), encoding="utf8")
        print(f"takes chosen: {min(at + CHUNK, len(todo))} of {len(todo)}", flush=True)
    return takes
