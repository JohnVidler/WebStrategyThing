#!/usr/bin/env python3
"""Record the background radio chatter: `npm run voice:chatter`, from the repository root.

The lines are in chatter.yaml, the voices in cast.yaml (Control's is in tutorial.yaml). Chooses a take of each line
(pick_takes.py, kept in chatter_takes.json), makes the clips (generate.py) and installs them in place of everything under
`chatter/` in the sound folder (install.py). With `--review` it only makes the clips, in tools/voice/out/chatter.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import yaml

import engines
import install
import pick_takes

HERE = Path(__file__).resolve().parent
OUT = HERE / "out" / "chatter"
ASSETS = HERE.parent.parent / "assets" / "core" / "sound"
ROUNDS = ((1, 2, 3, 4), (5, 6, 7, 8))


def speakers(cast: dict, tutorial: dict) -> dict:
    """The voice, mood and radio of everyone who may speak in the chatter."""
    control = tutorial["profile"]["control"]
    return {"control": {"voice": control["voices"]["qwen"], "mood": tutorial["mood"]["control"]["level"], "radio": "comms"},
            **cast["voices"]}


def main() -> int:
    read = lambda name: yaml.safe_load((HERE / name).read_text(encoding="utf8"))  # noqa: E731
    cfg, tutorial = read("chatter.yaml"), read("tutorial.yaml")
    who = speakers(read("cast.yaml"), tutorial)
    # One speaker per clip line, so each has its own take.
    lines = [{**line, "id": f"{line['id']}-{p}", "of": line["id"], "profiles": [p]} for line in cfg["line"] for p in line["profiles"]]
    wanted = [{"id": n["id"], "who": n["profiles"][0], "text": " ".join(engines.TAG.sub("", n["text"]).split()),
               "voice": who[n["profiles"][0]]["voice"], "mood": who[n["profiles"][0]]["mood"]} for n in lines]
    # The same words with and without tones are one take.
    first: dict = {}
    for n in wanted:
        first.setdefault((n["who"], n["text"]), n)
    takes = pick_takes.pick(list(first.values()), engines.make_engine("qwen", tutorial["engine"], tutorial["meta"]),
                            HERE / "out" / "chatter-takes", HERE / "chatter_takes.json", ROUNDS)
    for line, n in zip(lines, wanted):
        take = takes[first[(n["who"], n["text"])]["id"]]
        line["options"] = {"qwen": {"mood": take["mood"], "seed": take["seed"]}}
    places = {n["id"]: f"chatter/{n['of']}/qwen.{n['profiles'][0]}" for n in lines}
    used = {n["profiles"][0] for n in lines}
    OUT.mkdir(parents=True, exist_ok=True)
    config = OUT / "config.yaml"
    config.write_text(yaml.safe_dump({
        **cfg, "engine": tutorial["engine"], "line": [{k: v for k, v in n.items() if k != "of"} for n in lines],
        "profile": {p: {"voices": {"qwen": who[p]["voice"]}, "radio": who[p]["radio"]} for p in sorted(used)},
    }, sort_keys=False, allow_unicode=True), encoding="utf8")
    if subprocess.run([sys.executable, str(HERE / "generate.py"), "--config", str(config), "--out", str(OUT)]).returncode:
        return 1
    if "--review" in sys.argv[1:]:
        print(f"Clips to listen to are in {OUT}. Nothing was installed.")
        return 0
    done = install.install(OUT, ASSETS, [], prefix="chatter-", place=lambda clip: places[clip.split(".", 1)[0]] + ".mp3")
    print(f"{done['files']} chatter clips installed ({done['copied']} copied). Now run `npm run assets:lock`.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
