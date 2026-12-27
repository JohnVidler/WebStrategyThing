#!/usr/bin/env python3
"""Record the tutorial's spoken lines: `npm run voice:tutorial`, from the repository root.

Reads the lines from scripts/tutorial/m<n>.mjs (through build-tutorial.mjs) and the cast from tutorial.yaml, makes the
clips that changed (pick_takes.py chooses a take, generate.py makes the clip), installs them under `campaign/<campaign>/<level>/` (install.py; nothing else in the
sound folder is touched; lines with the same speaker, delivery and words are one recording, kept as high as it is shared),
notes each clip's length and words in scripts/tutorial/voices.json, and rebuilds the levels with them.
With `--review` it only makes the clips, in tools/voice/out/tutorial, to listen to first.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import zlib
from pathlib import Path

import soundfile as sf
import yaml

import engines
import install
import pick_takes

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = HERE / "out" / "tutorial"
ASSETS = ROOT / "assets" / "core" / "sound"


def build(*args: str) -> None:
    npx = shutil.which("npx") or sys.exit("npx is not on the PATH")
    subprocess.run([npx, "tsx", "scripts/build-tutorial.mjs", *args], cwd=ROOT, check=True)


def recordings(lines: list[dict]):
    """Group the lines into recordings. Returns the lines to record (each with every tag that plays it) and a function
    from a clip's name in out/ to its path in the sound folder."""
    groups: dict = {}
    for n in lines:
        groups.setdefault((n["who"], n["delivery"], n["text"]), []).append(n)
    takes, places, taken = [], {}, set()
    for same in groups.values():
        first = same[0]
        folder = install.campaign_folder([(n["campaign"], n["level"]) for n in same])
        name = first["id"].split("-", 1)[1]  # `m1-welcome` is `welcome` in its folder
        if (folder, name) in taken:  # two shared recordings of the same key: keep the mission number
            name = first["id"]
        taken.add((folder, name))
        places[first["id"]] = f"{folder}/{name}"
        takes.append({**first, "tags": [n["tag"] for n in same]})

    def place(clip: str) -> str:
        line, rest = clip.split(".", 1)
        return f"{places[line]}.{rest}"

    return takes, place


def wrapped(line_id: str, text: str, usual: list[str], sometimes: list[list[str]]) -> str:
    """The line with its radio sounds round it: about one in four has one of the `sometimes` pairs, always the same one."""
    n = zlib.crc32(line_id.encode("utf8"))
    before, after = sometimes[n // 4 % len(sometimes)] if sometimes and n % 4 == 0 else usual
    return " ".join(p for p in (before, text, after) if p)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    lines_path = OUT / "lines.json"
    build("--lines", str(lines_path))
    lines = json.loads(lines_path.read_text(encoding="utf8"))
    cfg = yaml.safe_load((HERE / "tutorial.yaml").read_text(encoding="utf8"))
    wraps = {name: (p.pop("wrap", ["", ""]), p.pop("sometimes", [])) for name, p in cfg["profile"].items()}
    moods, line_moods, line_say = cfg.pop("mood"), cfg.pop("line_mood"), cfg.pop("line_say")
    voices = [p["voices"]["qwen"] for p in cfg["profile"].values()]
    if len(set(voices)) != len(voices):
        sys.exit("two characters share a voice")
    for n in lines:
        if n["who"] not in cfg["profile"] or n["delivery"] not in cfg["emotion"]:
            sys.exit(f"{n['id']}: no character {n['who']!r} or delivery {n['delivery']!r} in tutorial.yaml")
        n["voice"] = cfg["profile"][n["who"]]["voices"]["qwen"]
        n["mood"] = line_moods.get(n["id"]) or moods[n["who"]][n["delivery"]]
        n["say"] = line_say.get(n["id"])
    cfg["line"] = [{"id": n["id"], "text": wrapped(n["id"], n["say"] or n["text"], *wraps[n["who"]]),
                    "tags": [n["tag"]], "emotion": n["delivery"], "profiles": [n["who"]]} for n in lines]
    takes, place = recordings(lines)  # a repeated line is recorded once, with every tag that plays it
    tags = {t["id"]: t["tags"] for t in takes}
    chosen = pick_takes.pick(takes, engines.make_engine("qwen", cfg["engine"], cfg["meta"]), HERE / "out" / "takes")
    cfg["line"] = [{**line, "tags": tags[line["id"]],
                    "options": {"qwen": {"mood": chosen[line["id"]]["mood"], "seed": chosen[line["id"]]["seed"]}}} for line in cfg["line"] if line["id"] in tags]
    config = OUT / "config.yaml"
    config.write_text(yaml.safe_dump(cfg, sort_keys=False, allow_unicode=True), encoding="utf8")
    if subprocess.run([sys.executable, str(HERE / "generate.py"), "--config", str(config), "--out", str(OUT)]).returncode:
        return 1
    if "--review" in sys.argv[1:]:
        print(f"Clips to listen to are in {OUT}. Nothing was installed.")
        return 0
    done = install.install(OUT, ASSETS, [], prefix=install.STORY, place=place)
    clip_of = {t: OUT / Path(e["filename"]).name.removeprefix(install.PREFIX)
               for e in json.loads((OUT / "sound_manifest.fragment.json").read_text(encoding="utf8")) for t in e["tags"]}
    missing = [n["id"] for n in lines if n["tag"] not in clip_of or not clip_of[n["tag"]].is_file()]
    if missing:
        sys.exit(f"no clip was made for {', '.join(missing)}")
    heard = {n["tag"]: {"who": n["who"], "ms": round(sf.info(str(clip_of[n["tag"]])).duration * 1000), "text": n["text"]} for n in lines}
    (ROOT / "scripts" / "tutorial" / "voices.json").write_text(json.dumps(heard, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
    print(f"{done['files']} tutorial clips installed ({done['copied']} copied). Now run `npm run assets:lock`.")
    build()
    return 0


if __name__ == "__main__":
    sys.exit(main())
