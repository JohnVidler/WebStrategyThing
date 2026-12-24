"""Tests for the engine plumbing in generate.py. They need no model: speech comes from workers/tone.py (a tone per
job) and from a recorded file made on the fly. Run with the venv's Python from anywhere:

    tools/voice/.venv/Scripts/python -m unittest discover -s tools/voice -p "test_*.py"

Not part of `npm test` (the project's Node test run does not use this Python environment).
"""
import argparse
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import engines  # noqa: E402
import generate  # noqa: E402

PY = sys.executable  # the interpreter running the tests also runs the tone worker (it has numpy and soundfile)

CONFIG = """
meta: {{ format: "wav", language: "en-gb", engines: ["tone", "plain"], inflections: ["up", "down"] }}
engine:
  tone:
    type: "exec"
    command: [{py}, "workers/tone.py"]
    tags: {{ groan: "<groan>" }}
  plain:
    type: "exec"
    command: [{py}, "workers/tone.py"]
profile:
  marine: {{ voices: {{ tone: "a", plain: "b" }}, radio: "none", speeds: [1.0] }}
  nobody: {{ radio: "none", speeds: [1.0] }}
emotion:
  neutral: {{}}
  tired: {{ prefixes: ["", "{{groan}}"], prefix_pause_ms: 100 }}
line:
  - {{ id: "one", text: "Moving out", tags: ["order.move"], emotion: "tired" }}
  - {{ id: "wording", text: "Hello there", text_for: {{ plain: "Hi" }}, tags: ["x"] }}
  - {{ id: "cutline", text: "one two three four", tags: ["x"], engines: ["plain"], profiles: ["marine"],
       inflections: ["up", "down"], cut: {{ at: "one two", static_ms: 300 }} }}
  - {{ id: "plainline", text: "one two", tags: ["x"], engines: ["plain"], profiles: ["marine"], inflections: ["flat"] }}
  - {{ id: "evline", text: "{{beep}} one two {{squelch}}", tags: ["x"], engines: ["plain"], profiles: ["marine"],
       inflections: ["flat"] }}
  - {{ id: "cutev", text: "one {{beep}} two three four", tags: ["x"], engines: ["plain"], profiles: ["marine"],
       speeds: [1.0, 1.01], cut: {{ at: "one two", static_ms: [200, 800], fade_ms: 3 }} }}
  - {{ id: "scream", text: "Argh!", tags: ["death.unit"], engines: ["sample"], samples: ["{sample}"],
       profiles: ["marine"] }}
"""


def run(cfg_path: Path, out: Path, **kw) -> str:
    args = argparse.Namespace(config=cfg_path, out=out, only=[], profile=[], engine=[], force=False, **kw)
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        generate.run(args)
    return buf.getvalue()


class EngineTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.sample = self.dir / "argh.wav"
        sf.write(self.sample, (0.4 * np.sin(np.arange(12000) / 7)).astype(np.float32), 16000)  # not 24 kHz on purpose
        self.cfg = self.dir / "voices.yaml"
        self.cfg.write_text(CONFIG.format(py=json.dumps(PY), sample=self.sample.as_posix()), encoding="utf8")
        self.out = self.dir / "out"

    def tearDown(self):
        self.tmp.cleanup()

    def names(self):
        return sorted(p.name for p in self.out.glob("*.wav"))

    def test_tags_skip_and_text_for(self):
        log = run(self.cfg, self.out)
        names = self.names()
        # the engine that maps {groan} makes the groan clips; the one that cannot voice it skips them, keeps plain ones
        self.assertTrue(any(".groan.tone." in n for n in names))
        self.assertFalse(any(".groan.plain." in n for n in names))
        self.assertTrue(any(".plain.plain." in n for n in names))
        self.assertIn("skip plain: one.tired with '{groan}' uses a sound it cannot voice", log)
        # a profile with no voice for an engine is skipped, not an error
        self.assertFalse(any(".nobody." in n for n in names))
        self.assertIn("profile nobody has no voice", log)
        # both engines render "wording"; the manifest lists every clip with the line's tags
        self.assertTrue(any(n.startswith("wording.neutral.tone.") for n in names))
        self.assertTrue(any(n.startswith("wording.neutral.plain.") for n in names))
        manifest = json.loads((self.out / "sound_manifest.fragment.json").read_text())
        self.assertEqual(len(manifest), len(names))
        self.assertTrue(all(m["tags"] for m in manifest))

    def test_sample_engine_resamples_and_is_cached(self):
        run(self.cfg, self.out)
        clip = self.out / "scream.neutral.sample.marine.up.1.wav"
        self.assertTrue(clip.exists())
        data, rate = sf.read(clip)
        self.assertEqual(rate, 24000)
        self.assertLess(abs(len(data) / rate - 0.75), 0.15)  # 12000 samples at 16 kHz, plus radio-less padding
        # nothing changed: nothing is remade
        self.assertIn("0 made", run(self.cfg, self.out).splitlines()[-1])
        # a replaced recording is picked up
        sf.write(self.sample, (0.4 * np.sin(np.arange(8000) / 3)).astype(np.float32), 16000)
        self.assertIn("2 made", run(self.cfg, self.out).splitlines()[-1])  # up and down

    def test_engine_filter_keeps_other_clips(self):
        run(self.cfg, self.out)
        before = self.names()
        args = argparse.Namespace(config=self.cfg, out=self.out, only=[], profile=[], engine=["tone"], force=True)
        with contextlib.redirect_stdout(io.StringIO()):
            generate.run(args)
        self.assertEqual(before, self.names())  # a filtered run never deletes the other engines' clips

    def test_cut_off_line(self):
        log = run(self.cfg, self.out)
        # a cut line is made once, flat, whatever inflections it lists
        cut_clips = sorted(p.name for p in self.out.glob("cutline.*"))
        self.assertEqual(cut_clips, ["cutline.neutral.plain.marine.flat.1.wav"])
        said = float(log.split("cutline.neutral.plain.marine.flat.1.wav")[1].split("(cut at ")[1].split("s)")[0])
        data, rate = sf.read(self.out / cut_clips[0])
        self.assertAlmostEqual(len(data) / rate, said + 0.3, delta=0.02)  # the voice stops, then 300 ms of static
        before, after = data[: int((said - 0.05) * rate)], data[int(said * rate) + 100:]
        self.assertGreater(np.sqrt(np.mean(before[-2400:] ** 2)), 0.01)   # speech right up to the cut
        self.assertGreater(np.sqrt(np.mean(after ** 2)), 0.005)           # then static, not silence
        # the cut is placed by text: "one two" is 6 of 15 letters, so about 40% of the way through the voice
        self.assertAlmostEqual(generate.resolve_cut({"id": "l", "cut": {"at": "One two"}}, "one two three four", False)["fraction"],
                               6 / 15, places=3)

    def test_radio_events_in_a_line(self):
        run(self.cfg, self.out)
        plain, ev = (sf.read(self.out / f"{n}.neutral.plain.marine.flat.1.wav") for n in ("plainline", "evline"))
        # a beep (110 ms + 50 ms pad each side) in front and a squelch (140 ms + 40 ms pad each side) behind
        self.assertAlmostEqual(len(ev[0]) / ev[1] - len(plain[0]) / plain[1], 0.21 + 0.22, delta=0.03)
        first = ev[0][int(0.06 * ev[1]): int(0.15 * ev[1])]          # inside the beep, before the speech
        freqs = np.fft.rfftfreq(len(first), 1 / ev[1])
        self.assertAlmostEqual(freqs[np.abs(np.fft.rfft(first * np.hanning(len(first)))).argmax()], 1000, delta=40)

    def test_cut_among_events_and_random_static_length(self):
        log = run(self.cfg, self.out)
        durations = []
        for take in (1, 2):
            name = f"cutev.neutral.plain.marine.flat.{take}.wav"
            said = float(log.split(name)[1].split("(cut at ")[1].split("s)")[0])
            data, rate = sf.read(self.out / name)
            static = len(data) / rate - said
            self.assertTrue(0.2 <= static <= 0.8, static)            # a length from the [200, 800] ms range
            durations.append(round(static, 3))
            self.assertGreater(said, 0.3 + 0.21)                       # after the first word and the beep
        self.assertNotEqual(durations[0], durations[1])                # each take draws its own length

    def test_static_steps_only_in_long_bursts(self):
        same = lambda n, steps: generate.make_static(n, np.random.default_rng(3), 1.0, -6.0, True, steps=steps)  # noqa: E731
        short = int(0.5 * 24000)                                       # under steps_from_ms (600): untouched
        self.assertTrue(np.array_equal(same(short, True), same(short, False)))
        long_n = 4 * 24000
        level = lambda a: np.array([np.sqrt(np.mean(a[i:i + 2400] ** 2)) for i in range(0, len(a) - 2400, 2400)])  # noqa: E731
        stepped = level(generate.make_static(long_n, np.random.default_rng(3), 1.0, -6.0, True, tail_db=0.0, step_db=12.0))
        steady = level(generate.make_static(long_n, np.random.default_rng(3), 1.0, -6.0, True, tail_db=0.0, steps=False))
        # with no decay and no steps the bed is steady; with steps its level jumps between plateaus
        self.assertGreater(np.ptp(20 * np.log10(stepped[8:])), np.ptp(20 * np.log10(steady[8:])) + 3)
        # tail_db sets where it ends up: a high tail keeps the bed up
        loud = generate.make_static(long_n, np.random.default_rng(3), 1.0, -6.0, False, tail_db=-6.0, steps=False)
        quiet = generate.make_static(long_n, np.random.default_rng(3), 1.0, -6.0, False, tail_db=-30.0, steps=False)
        self.assertGreater(np.abs(loud[-4800:]).mean(), 8 * np.abs(quiet[-4800:]).mean())

    def test_event_parsing_and_presets(self):
        events = generate.EVENT_DEFAULTS
        self.assertEqual(generate.split_events("{beep} Moving {groan} out {squelch}", events),
                         [("event", "beep"), ("speech", "Moving {groan} out"), ("event", "squelch")])
        self.assertEqual(generate.split_events("just words", events), [("speech", "just words")])
        # a custom preset with its own kind works as a marker; a preset with no kind is refused
        self.cfg.write_text('event:\n  roger: {kind: "beep", freqs_hz: [1500, 1100]}\nline: []\n', encoding="utf8")
        self.assertIn("roger", generate.load_config(self.cfg)["event"])
        self.cfg.write_text('event:\n  mystery: {ms: 100}\nline: []\n', encoding="utf8")
        with self.assertRaises(SystemExit):
            generate.load_config(self.cfg)
        # two tones make a longer sound than one
        rng = np.random.default_rng(1)
        one = generate.make_event({"kind": "beep", "freqs_hz": [1000], "ms": 100, "gap_ms": 20, "pad_ms": 0}, rng, 1.0)
        two = generate.make_event({"kind": "beep", "freqs_hz": [1500, 1100], "ms": 100, "gap_ms": 20, "pad_ms": 0}, rng, 1.0)
        self.assertEqual(len(two), len(one) * 2 + int(0.02 * 24000))

    def test_cut_validation(self):
        line = {"id": "l", "cut": {"at": "nope"}}
        with self.assertRaises(SystemExit):  # not the start of the text
            generate.resolve_cut(line, "one two", False)
        with self.assertRaises(SystemExit):  # the whole line: nothing to cut
            generate.resolve_cut({"id": "l", "cut": {"at": "one two"}}, "one two", False)
        with self.assertRaises(SystemExit):  # recordings have no text to measure
            generate.resolve_cut({"id": "l", "cut": {"at": "one"}}, "one two", True)
        self.assertEqual(generate.resolve_cut({"id": "l", "cut": {"ms": 400}}, "x", True)["ms"], 400.0)
        # tags are not spoken, so they do not move the cut
        self.assertEqual(generate.cut_weight("{fear} one"), generate.cut_weight("one"))
        for bad in ("{at: x, ms: 5}", "{static_ms: 5}", "{ms: -1}", "{fraction: 1.5}", "{at: x, volume: 3}"):
            self.cfg.write_text(f'line:\n  - {{id: "a", text: "x", tags: ["t"], cut: {bad}}}\n', encoding="utf8")
            with self.assertRaises(SystemExit, msg=bad):
                generate.load_config(self.cfg)

    def test_static_level(self):
        rng = np.random.default_rng(1)
        s = generate.make_static(24000, rng, 0.8, -9.0, True)
        self.assertAlmostEqual(20 * np.log10(np.abs(s).max() / 0.8), -9.0, delta=0.1)
        self.assertGreater(np.abs(s[:2400]).mean(), 4 * np.abs(s[-2400:]).mean())  # dies away

    def test_unknown_engine_and_bad_yaml(self):
        self.cfg.write_text("meta: {engines: [nope]}\n", encoding="utf8")
        with self.assertRaises(SystemExit) as e:
            generate.load_config(self.cfg)
        self.assertIn("engine 'nope' is not defined", str(e.exception))
        self.cfg.write_text("meta: [unclosed\n", encoding="utf8")
        with self.assertRaises(SystemExit):
            generate.load_config(self.cfg)

    def test_unquoted_yaml_gotchas_are_caught(self):
        self.cfg.write_text('line:\n  - {id: "a", text: yes, tags: ["t"]}\n', encoding="utf8")
        with self.assertRaises(SystemExit) as e:
            generate.load_config(self.cfg)
        self.assertIn("must be strings", str(e.exception))

    def test_render(self):
        e = engines.Engine("x", {"tags": {"sigh": "<sigh>"}}, {})
        self.assertEqual(e.render("{sigh}  Fine."), "<sigh> Fine.")
        self.assertIsNone(e.render("{groan} Fine."))
        strip = engines.Engine("y", {"on_unsupported": "strip"}, {})
        self.assertEqual(strip.render("{groan} Fine."), "Fine.")


if __name__ == "__main__":
    unittest.main()
