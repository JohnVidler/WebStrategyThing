#!/usr/bin/env python3
"""Record the unit voices and match alerts: `npm run voice:units`, from the repository root.

Takes the lines of voices.yaml and has the tutorial's cast say them (units.yaml: who speaks for whom, and how), chooses a
take of each (pick_takes.py, kept in unit_takes.json), makes the clips (generate.py) and installs them in place of
everything under `voice/` in the sound folder (install.py). With `--review` it only makes the clips, in
tools/voice/out/units, to listen to first. A run that is stopped goes on where it was.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import yaml

import engines
import generate
import install
import pick_takes

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = HERE / "out" / "units"
ASSETS = ROOT / "assets" / "core" / "sound"
ROUNDS = ((1, 2, 3, 4), (5, 6, 7, 8))


def clips_of(cfg: dict, cast: dict, events: set[str]) -> list[dict]:
    """Every recording to make: {id, place, profile, who, text, voice, mood, offset, clip}, where `text` is the words the
    voice says and `clip` the line for generate.py (radio events included)."""
    units, voices = cfg["units"], cfg["voices"]
    out = []
    for line in voices["line"]:
        for emotion in generate.line_emotions(line):
            emo = voices["emotion"].get(emotion) or {}
            # Spoken prefixes only: a {groan} is a sound Qwen makes from the mood, on the lines that ask for one.
            prefixes = [p for p in line.get("prefixes", emo.get("prefixes", [""])) if "{" not in p]
            for profile in line.get("profiles", list(voices["profile"])):
                prof = voices["profile"][profile]
                if emotion not in prof.get("emotions", [emotion]):
                    continue
                who = units["who"][profile]
                moods = [units["mood"][who][emotion]]

                def spoken(m) -> str:
                    if m.group(1) in events:
                        return m.group(0)
                    moods.append(units["tag_mood"][m.group(1)])
                    return ""

                words = engines.TAG.sub(spoken, line["text"]).strip()
                for prefix in prefixes:
                    text = f"{prefix} {words}".strip()
                    alert = not any(t.startswith("voice.") for t in line["tags"])
                    clip_text = f"{units['alert_wrap']} {text}" if alert else text
                    for take in range(1, len(line.get("speeds", [1])) + 1):
                        kind = generate.slug(prefix) if prefix else "plain"
                        name = "-".join([line["id"], emotion, kind, profile, str(take)])
                        clip = {"id": name, "text": clip_text, "tags": line["tags"], "emotion": "neutral", "profiles": [profile]}
                        clip.update({k: line[k] for k in ("cut", "dropout") if k in line})
                        out.append({
                            "id": name, "place": f"voice/{line['id']}/{emotion}/{kind}/qwen.{profile}.{take}",
                            "profile": profile, "who": who, "text": " ".join(engines.TAG.sub("", text).split()),
                            "voice": cast["profile"][who]["voices"]["qwen"], "mood": " ".join(moods),
                            "offset": 100 * (take - 1), "clip": clip,
                        })
    return out


def main() -> int:
    read = lambda name: yaml.safe_load((HERE / name).read_text(encoding="utf8"))  # noqa: E731
    cfg, cast = {"units": read("units.yaml"), "voices": read("voices.yaml")}, read("tutorial.yaml")
    voices = cfg["voices"]
    event = {**(voices.get("event") or {}), "uplink": cast["event"]["uplink"]}
    clips = clips_of(cfg, cast, set(event) | set(generate.EVENT_DEFAULTS))
    # The two machine speakers say the same words in the same voice, so they share a take.
    first: dict = {}
    for c in clips:
        first.setdefault((c["text"], c["voice"], c["mood"], c["offset"]), c)
    chosen = pick_takes.pick(list(first.values()), engines.make_engine("qwen", cast["engine"], cast["meta"]),
                             HERE / "out" / "unit-takes", HERE / "unit_takes.json", ROUNDS)
    for c in clips:
        take = chosen[first[(c["text"], c["voice"], c["mood"], c["offset"])]["id"]]
        c["clip"]["options"] = {"qwen": {"mood": take["mood"], "seed": take["seed"]}}
    OUT.mkdir(parents=True, exist_ok=True)
    config = OUT / "config.yaml"
    config.write_text(yaml.safe_dump({
        "meta": {**cast["meta"], "volume": voices["meta"]["volume"], "pitchVariance": cfg["units"]["pitchVariance"]},
        "engine": cast["engine"], "event": event, "dropout": voices["dropout"], "radio": voices["radio"],
        "profile": {p: {"voices": {"qwen": cast["profile"][w]["voices"]["qwen"]}, "radio": voices["profile"][p]["radio"]}
                    for p, w in cfg["units"]["who"].items()},
        "emotion": {"neutral": {}}, "line": [c["clip"] for c in clips],
    }, sort_keys=False, allow_unicode=True), encoding="utf8")
    if subprocess.run([sys.executable, str(HERE / "generate.py"), "--config", str(config), "--out", str(OUT)]).returncode:
        return 1
    if "--review" in sys.argv[1:]:
        print(f"Clips to listen to are in {OUT}. Nothing was installed.")
        return 0
    places = {c["id"]: c["place"] for c in clips}
    done = install.install(OUT, ASSETS, list(voices["profile"]), place=lambda clip: places[clip.split(".", 1)[0]] + ".mp3")
    print(f"{done['files']} unit clips installed ({done['copied']} copied, {done['bytes'] / 1e6:.1f} MB). Now run `npm run assets:lock`.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
