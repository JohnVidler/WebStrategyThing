#!/usr/bin/env python3
"""Install the generated voice clips into the game: copies tools/voice/out/*.mp3 to assets/core/sound/ as
`voice/<line>/<delivery>/<engine or prefix>/<rest>` (the first three dot-separated parts of the clip name are folders) and writes their entries (and one tag entry per speaker x line) into
assets/core/sound/sound_manifest.json. Run it with the venv's Python (or `npm run voice:install`):

    tools/voice/.venv/Scripts/python tools/voice/install.py [--out DIR] [--assets DIR] [--default-speaker marine]

Idempotent. It owns exactly the files under `voice/` and the tag entries `voice.<speaker>.<line>` (speakers
are the profile names of voices.yaml); a rerun replaces those, removes stale ones and the folders that empties, and
every other manifest entry keeps its text byte for byte.

There are three sets, and installing one never removes another's: `voice/`, `chatter/` (--chatter) and the mission
lines under `campaign/` (tutorial.py, set `story-`).
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
PREFIX = "voice-"
STORY = "story-"  # the set of mission lines, kept under campaign/
AUDIO = {".mp3", ".ogg", ".wav"}


def nested_name(name: str) -> str:
    """Where `voice-<clip>` or `chatter-<clip>` lives in the sound folder: `voice/` or `chatter/`, then the clip's first
    three dot-separated parts as folders, then the rest as the file name."""
    kind, _, clip = name.partition("-")
    parts = clip.split(".")
    return "/".join([kind, *parts[:3], ".".join(parts[3:])]) if len(parts) > 4 else name


def campaign_folder(uses) -> str:
    """The folder for a mission recording, from the (campaign id, level id) of every level that plays it: the level's
    own, the campaign's when two or more of its levels share it, `campaign/` when two or more campaigns do."""
    campaigns = {c for c, _ in uses}
    if len(campaigns) != 1:
        return "campaign"
    levels = {level for _, level in uses}
    return "/".join(["campaign", *campaigns, *(levels if len(levels) == 1 else [])])


def relative_name(filename: str) -> str:
    """A manifest `filename` as a path inside the sound folder."""
    path = filename.replace("\\", "/")
    return path[len("sound/"):] if path.startswith("sound/") else path


def own_file(rel: str, tags: list, prefix: str) -> bool:
    """Whether a file entry belongs to the set `prefix`. Under campaign/ only the recorder's own lines do: a sound
    added there by hand is left alone."""
    if prefix == STORY and rel.startswith("campaign/"):
        return bool(tags) and all(t.startswith("story.tutorial.") for t in tags)
    return rel.startswith((prefix, prefix[:-1] + "/"))  # `voice/...`, or an old flat `voice-...`


def own_audio(assets: Path, prefix: str) -> set[str]:
    """The audio on disk that the set made, listed or not."""
    found = []
    for top in assets.glob(prefix + "*"):
        found += top.rglob("*") if top.is_dir() else [top]
    if prefix == STORY:  # under campaign/, only names shaped like a recording
        for engine in ("kokoro", "qwen"):
            found += (assets / "campaign").rglob(f"*.{engine}.*.flat.*")
    else:
        found += (assets / prefix[:-1]).rglob("*")
    return {f.relative_to(assets).as_posix() for f in found if f.is_file() and f.suffix in AUDIO}


def remove(assets: Path, rel: str) -> None:
    """Delete a file, and the folders that leaves empty."""
    path = assets / rel
    path.unlink(missing_ok=True)
    for folder in path.parents:
        if folder == assets or not folder.is_dir() or any(folder.iterdir()):
            break
        folder.rmdir()


def scan_items(text: str) -> tuple[str, list[tuple[str, str]], str]:
    """Split a JSON array of objects into (lead, [(separator before, item text)], tail) without changing a character."""
    start = text.index("[") + 1
    items: list[tuple[int, int]] = []
    depth, in_str, esc, begin = 0, False, False, -1
    for i in range(start, len(text)):
        c = text[i]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
        elif c == '"':
            in_str = True
        elif c == "{":
            if depth == 0:
                begin = i
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                items.append((begin, i + 1))
    out, prev = [], start
    for a, b in items:
        out.append((text[prev:a], text[a:b]))
        prev = b
    return text[:start], out, text[prev:]


def own_tag(tag: str, speakers: set[str]) -> bool:
    parts = tag.split(".")
    return len(parts) >= 3 and parts[0] == "voice" and parts[1] in speakers


def file_entry_text(e: dict, nl: str) -> str:
    j = lambda v: json.dumps(v, ensure_ascii=False)  # noqa: E731
    vol = e.get("volume", 1.0)
    vol_text = f'{{ "min": {vol["min"]}, "max": {vol["max"]} }}' if isinstance(vol, dict) else j(vol)
    rows = [f'"filename": {j(e["filename"])}', f'"name": {j(e["name"])}', f'"author": {j(e["author"])}',
            f'"license": {j(e["license"])}', f'"url": {j(e["url"])}', f'"tags": [{", ".join(j(t) for t in e["tags"])}]',
            f'"volume": {vol_text}', f'"pitchVariance": {j(e.get("pitchVariance", 0))}']
    return "  {" + nl + (("," + nl).join("    " + r for r in rows)) + nl + "  }"


def tag_entry_text(tag: str, use: list[str], positional: bool = True) -> str:
    pos = "" if positional else ', "positional": false'
    return '  {"tag": %s, "use": [%s]%s}' % (json.dumps(tag), ", ".join(json.dumps(u) for u in use), pos)


def install(out: Path, assets: Path, speakers: list[str], default: str = "marine", prefix: str = PREFIX, place=None) -> dict:
    """Copy the clips and rewrite the manifest. Returns counts for the log.

    `prefix` names the set of files owned; with no `speakers` there are no tag entries to write (background chatter).
    `place` maps a clip's name in out/ to its path in the sound folder (default: `nested_name` of prefix + name)."""
    place = place or (lambda clip: nested_name(prefix + clip))
    fragment = json.loads((out / "sound_manifest.fragment.json").read_text(encoding="utf8"))
    manifest_path = assets / "sound_manifest.json"
    text = manifest_path.read_bytes().decode("utf8")
    nl = "\r\n" if "\r\n" in text else "\n"
    spk = set(speakers)

    # The clips to install: those with a file in out/.
    clips: list[dict] = []
    for e in fragment:
        base = Path(e["filename"].replace("\\", "/")).name
        clip = base[len(PREFIX):] if base.startswith(PREFIX) else base  # the generator lists `voice-<clip>`; out/ holds <clip>
        src = out / clip
        if not src.is_file():
            continue
        installed = place(clip)
        clips.append({**e, "filename": f"sound/{installed}", "_src": src, "_dst": assets / installed})
    names = {c["filename"][len("sound/"):] for c in clips}

    lead, items, tail = scan_items(text)
    parsed = [json.loads(t) for _, t in items]
    keep: list[tuple[str, str]] = []
    generic_lines: set[str] = set()
    owned: set[str] = set()  # files of the entries being replaced
    others: set[str] = set()  # files of every other entry: never deleted
    for (sep, t), p in zip(items, parsed):
        tag, filename = p.get("tag"), p.get("filename")
        if isinstance(tag, str):
            if own_tag(tag, spk):
                continue
            if tag.startswith("voice.") and tag.split(".")[1] not in spk:
                generic_lines.add(tag[len("voice."):])  # the old generic entries list every line
        elif isinstance(filename, str):
            rel = relative_name(filename)
            if own_file(rel, p.get("tags", []), prefix):
                if ".." not in rel.split("/") and not Path(rel).is_absolute():
                    owned.add(rel)
                continue
            others.add(rel)
        keep.append((sep, t))

    # Files: replace what changed, drop stale ones.
    for rel in (owned | own_audio(assets, prefix)) - names - others:
        remove(assets, rel)
    copied = 0
    for c in clips:
        dst = c["_dst"]
        dst.parent.mkdir(parents=True, exist_ok=True)
        if not dst.exists() or dst.read_bytes() != c["_src"].read_bytes():
            shutil.copyfile(c["_src"], dst)
            copied += 1

    # Tag entries: every speaker x line. A speaker without clips for a line plays the default speaker's.
    have = {t for c in clips for t in c["tags"]}
    speaker_re = re.compile(r"^voice\.(%s)\.(.+)$" % "|".join(re.escape(s) for s in speakers))
    lines = set(generic_lines) | {m.group(2) for t in have if (m := speaker_re.match(t))}
    tag_lines, fallbacks, empty = [], 0, 0
    for s in speakers:
        for line in sorted(lines):
            tag, base = f"voice.{s}.{line}", f"voice.{default}.{line}"
            if tag in have:
                tag_lines.append(tag_entry_text(tag, [], False))
            elif s != default and base in have:
                tag_lines.append(tag_entry_text(tag, [base], False))
                fallbacks += 1
            else:
                tag_lines.append(tag_entry_text(tag, [], False))
                empty += 1

    # The operator's announcements carry plain tags (alert.*, match.*): they join those tags' existing entries.

    block = [file_entry_text({k: v for k, v in c.items() if not k.startswith("_")}, nl) for c in clips] + tag_lines
    new = lead + "".join(sep + t for sep, t in keep)
    sep_block = ("," + nl + nl + "  ") if keep else (nl + "  ")
    body = sep_block + ("," + nl + "  ").join(b.lstrip() for b in block) if block else ""
    manifest_path.write_bytes((new + body + tail).encode("utf8"))
    size = sum(c["_dst"].stat().st_size for c in clips)
    return {"files": len(clips), "bytes": size, "copied": copied, "fallbacks": fallbacks, "empty": empty, "tags": len(tag_lines)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--assets", type=Path, default=ROOT / "assets" / "core" / "sound")
    ap.add_argument("--config", type=Path, default=HERE / "voices.yaml")
    ap.add_argument("--default-speaker", default="marine")
    ap.add_argument("--chatter", action="store_true", help="install the background chatter (chatter.yaml, out/chatter)")
    args = ap.parse_args()
    args.out = args.out or (HERE / "out" / "chatter" if args.chatter else HERE / "out")
    if args.chatter:
        r = install(args.out, args.assets, [], prefix="chatter-")
        print(f"{r['files']} chatter clips installed ({r['copied']} copied). Now run `npm run assets:lock`.")
        return 0
    import yaml
    cfg = yaml.safe_load(args.config.read_text(encoding="utf8"))
    speakers = list(cfg["profile"])
    if args.default_speaker not in speakers:
        sys.exit(f"--default-speaker {args.default_speaker!r} is not a profile")
    if not (args.out / "sound_manifest.fragment.json").is_file():
        sys.exit(f"{args.out / 'sound_manifest.fragment.json'} not found: run `npm run voice` first")
    r = install(args.out, args.assets, speakers, args.default_speaker)
    print(f"{r['files']} clips installed ({r['copied']} copied, {r['bytes'] / 1e6:.1f} MB), {r['tags']} tag entries "
          f"({r['fallbacks']} fall back to {args.default_speaker}, {r['empty']} empty). Now run `npm run assets:lock`.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
