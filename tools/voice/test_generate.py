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
import install  # noqa: E402
import pick_takes  # noqa: E402
import tutorial  # noqa: E402
import units  # noqa: E402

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

    def test_tick_reaches_full_size_before_the_voice_ends(self):
        sr = generate.SAMPLE_RATE
        t = np.arange(int(sr * 1.5)) / sr
        tone = (0.5 * np.sin(2 * np.pi * 150 * t)).astype(np.float32)

        def pitch(a, t0, t1):
            seg = a[int(sr * t0): int(sr * t1)] * np.hanning(int(sr * t1) - int(sr * t0))
            spec = np.abs(np.fft.rfft(seg, 1 << 18))
            return np.argmax(spec) * sr / (1 << 18)

        for st in (2.0, -2.0):
            out = generate.shape_tail(tone, st, 500, -30, 120)
            want = 150 * 2 ** (st / 12)
            end = out.size / sr
            self.assertAlmostEqual(pitch(out, 0.2, 0.6), 150, delta=2)  # before the ramp: untouched
            self.assertAlmostEqual(pitch(out, end - 0.3, end - 0.15), want, delta=want * 0.03)  # full size, still audible
        # with no hold the end of the voice is where the bend completes, so earlier windows only see part of it
        late = generate.shape_tail(tone, 2.0, 200, -30, 0)
        e = late.size / sr
        self.assertLess(pitch(late, e - 0.3, e - 0.15), 150 * 2 ** (1 / 12))

    def test_voice_tags_expand_per_profile_and_emotions_filter_speakers(self):
        cfg = self.dir / "speakers.yaml"
        cfg.write_text("""
meta: { format: "wav", engines: ["plain"], inflections: ["flat"] }
engine:
  plain: { type: "exec", command: [%s, "workers/tone.py"] }
radio: { machine: { vocoder: { bands: 8, carrier_hz: 100, mix: 0.9 }, ring: { hz: 70, mix: 0.2 },
                    comb: { ms: 4, feedback: 0.4 }, decimate_hz: 9000 } }
profile:
  marine: { voices: { plain: "a" }, radio: "none", emotions: ["neutral", "eager"] }
  bot: { voices: { plain: "b" }, radio: "machine", emotions: ["robot"] }
emotion:
  eager: {}
  robot: { inflections: ["flat"], replace: [["!", "."]] }
line:
  - { id: "human", text: "Go!", tags: ["voice.order.move", "alert.x"], emotion: ["neutral", "eager"] }
  - { id: "machine", text: "{chirp} Go!", tags: ["voice.order.move"], emotion: "robot" }
""" % json.dumps(PY), encoding="utf8")
        out = self.dir / "speakers-out"
        run(cfg, out)
        manifest = json.loads((out / "sound_manifest.fragment.json").read_text(encoding="utf8"))
        by_name = {m["filename"].split("/")[-1].removeprefix("voice-"): m["tags"] for m in manifest}  # the manifest names carry the install prefix
        self.assertEqual(set(by_name), {"human.neutral.plain.marine.flat.1.wav", "human.eager.plain.marine.flat.1.wav",
                                        "machine.robot.plain.bot.flat.1.wav"})  # nobody else sounds that emotion
        self.assertEqual(by_name["human.neutral.plain.marine.flat.1.wav"], ["voice.marine.order.move", "alert.x"])
        self.assertEqual(by_name["machine.robot.plain.bot.flat.1.wav"], ["voice.bot.order.move"])
        audio, _ = sf.read(out / "machine.robot.plain.bot.flat.1.wav")
        self.assertTrue(np.all(np.isfinite(audio)) and np.max(np.abs(audio)) > 0.1)

    def test_machine_effects(self):
        sr = generate.SAMPLE_RATE
        t = np.arange(int(sr * 0.6)) / sr
        voice = np.sin(2 * np.pi * 220 * t) * (0.6 + 0.4 * np.sin(2 * np.pi * 4 * t))

        def peak_hz(a):
            spec = np.abs(np.fft.rfft(a * np.hanning(a.size), 1 << 17))
            return np.argmax(spec) * sr / (1 << 17)

        voc = generate.vocode(voice, 16, 100.0, 1.0)
        self.assertEqual(voc.size, voice.size)
        self.assertTrue(np.all(np.isfinite(voc)))
        self.assertAlmostEqual(float(np.std(voc)), float(np.std(voice)), delta=0.05)  # level kept
        # the buzz replaces the voice's own pitch: the strongest frequency sits on a harmonic of the carrier (100 Hz)
        self.assertLess(abs(peak_hz(voc) / 100.0 - round(peak_hz(voc) / 100.0)), 0.08)
        ring = generate.ring_mod(voice, 100.0, 1.0)  # a 220 Hz tone becomes 120 and 320 Hz
        self.assertTrue(abs(peak_hz(ring) - 120.0) < 8.0 or abs(peak_hz(ring) - 320.0) < 8.0)
        comb = generate.comb_filter(np.r_[1.0, np.zeros(2000)], 4.0, 0.5)  # an impulse echoes every 4 ms at half height
        d = int(sr * 0.004)
        self.assertAlmostEqual(comb[d], 0.5, places=6)
        self.assertAlmostEqual(comb[2 * d], 0.25, places=6)
        dec = generate.decimate(voice, 6000.0)  # held samples: far fewer distinct values than the source
        self.assertLess(len(np.unique(dec)), len(np.unique(voice)) / 3)
        self.assertEqual(dec.size, voice.size)
        for bad in ({"vocoder": {"bands": 2}}, {"comb": {"feedback": 1.2}}, {"decimate_hz": 5}, {"ring": 3}):
            with self.assertRaises(SystemExit):
                generate.check_radio("radio.x", bad)

    def test_sweep_events(self):
        rng = np.random.default_rng(1)
        for name in ("chirp", "servo", "ping"):
            preset = generate.EVENT_DEFAULTS[name]
            a = generate.make_event(preset, rng, 0.5)
            self.assertGreater(a.size, generate.SAMPLE_RATE * 0.05, name)
            self.assertTrue(np.all(np.isfinite(a)), name)
            self.assertLessEqual(float(np.max(np.abs(a))), 0.5, name)
            self.assertGreater(float(np.max(np.abs(a))), 0.1, name)

    def test_stretch_changes_tempo_not_pitch(self):
        sr = generate.SAMPLE_RATE
        t = np.arange(int(sr * 1.0)) / sr
        tone = (0.5 * np.sin(2 * np.pi * 180 * t) * (0.7 + 0.3 * np.sin(2 * np.pi * 3 * t))).astype(np.float64)
        for rate in (0.8, 1.25):
            out = generate.stretch(tone, rate)
            self.assertAlmostEqual(out.size / tone.size, 1 / rate, delta=0.03)
            spec = np.abs(np.fft.rfft(out * np.hanning(out.size), 1 << 17))
            self.assertAlmostEqual(np.argmax(spec) * sr / (1 << 17), 180.0, delta=4.0)
            self.assertTrue(np.all(np.isfinite(out)))
        self.assertIs(generate.stretch(tone, 1.0), tone)

    def test_dropout_adds_static_and_a_tail(self):
        sr = generate.SAMPLE_RATE
        t = np.arange(int(sr * 1.2)) / sr
        voice = 0.5 * np.sin(2 * np.pi * 200 * t)
        preset = {"rate_hz": 3.0, "depth": 0.9, "static_db": -8.0, "bed_db": -20.0, "tail_ms": 400}
        a = generate.dropout_fx(voice, preset, np.random.default_rng(3))
        b = generate.dropout_fx(voice, preset, np.random.default_rng(3))
        self.assertTrue(np.array_equal(a, b))                       # same seed, same clip
        self.assertEqual(a.size, voice.size + int(sr * 0.4))        # the clip ends in static
        self.assertGreater(float(np.std(a[voice.size:])), 0.01)     # and the tail is not silent
        # the voice comes and goes: its level varies a lot between short windows
        lvl = [float(np.std(a[i: i + 2400])) for i in range(0, voice.size - 2400, 2400)]
        self.assertGreater(max(lvl) / max(1e-6, min(lvl)), 1.5)
        with self.assertRaises(SystemExit):
            generate.check_dropout("dropout.x", {"depth": 0})

    def test_tempo_is_drawn_per_clip_and_stable(self):
        cfg = self.dir / "tempo.yaml"
        cfg.write_text("""
meta: { format: "wav", engines: ["plain"], inflections: ["flat"], tempo_jitter: 0.1 }
engine:
  plain: { type: "exec", command: [%s, "workers/tone.py"] }
profile:
  marine: { voices: { plain: "a" }, radio: "none", speeds: [1.0, 1.0, 1.0, 1.0] }
emotion:
  fast: { speed: 1.3 }
line:
  - { id: "go", text: "Go", tags: ["x"], emotion: "fast" }
""" % json.dumps(PY), encoding="utf8")
        c = generate.load_config(cfg)
        args = argparse.Namespace(only=[], profile=[], engine=[], force=False)
        make = lambda: generate.plan_clips(c, lambda n: engines.make_engine(n, c["engine"], c["meta"]), args, self.dir / "o", {}, set())  # noqa: E731
        first = [s["parts"][0][1].speed for s in make()]
        self.assertEqual(first, [s["parts"][0][1].speed for s in make()])  # a rerun draws the same tempos
        self.assertEqual(len(set(first)), 4)                                 # four takes, four different tempos
        self.assertTrue(all(1.3 * 0.9 - 1e-3 <= v <= 1.3 * 1.1 + 1e-3 for v in first))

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


class InstallTests(unittest.TestCase):
    """install.py: clips and manifest entries into the game's sound folder."""

    OTHER = '  {"tag": "ui.click", "use": []},\r\n\r\n  {"tag": "voice.hit", "use": [], "positional": true},\r\n  {"tag": "alert.low_power", "use": [], "cooldownMs": 8000}'
    SPEAKERS = ["marine", "scout", "operator"]

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.out, self.assets = root / "out", root / "assets"
        self.out.mkdir()
        self.assets.mkdir()
        (self.assets / "other.mp3").write_bytes(b"other")
        (self.assets / "sound_manifest.json").write_bytes(
            ('[\r\n  {\r\n    "filename": "sound/other.mp3",\r\n    "name": "Other",\r\n    "author": "a",\r\n    "license": "CC0",\r\n    "url": "u",\r\n    "tags": ["ui.click"],\r\n    "volume": 1\r\n  },\r\n\r\n'
             + self.OTHER + "\r\n]\r\n").encode())
        self.before = (self.assets / "sound_manifest.json").read_bytes()
        self.set_clips({"a.neutral.kokoro.marine.flat.1.mp3": ["voice.marine.order.move"],
                        "a.neutral.kokoro.scout.flat.1.mp3": ["voice.scout.order.move"],
                        "b.neutral.kokoro.marine.flat.1.mp3": ["voice.marine.hit"],
                        "c.neutral.kokoro.operator.flat.1.mp3": ["alert.under_attack"]})

    def tearDown(self):
        self.tmp.cleanup()

    def set_clips(self, clips: dict):
        for f in self.out.glob("*.mp3"):
            f.unlink()
        frag = []
        for name, tags in clips.items():
            (self.out / name).write_bytes(name.encode())
            frag.append({"filename": f"sound/voice-{name}", "name": f"Voice: {name}", "author": "A", "license": "Apache 2.0 x",
                         "url": "http://u", "tags": tags, "volume": {"min": 0.8, "max": 1.0}, "pitchVariance": 0.05})
        (self.out / "sound_manifest.fragment.json").write_text(json.dumps(frag), encoding="utf8")

    def run_install(self):
        return install.install(self.out, self.assets, self.SPEAKERS)

    def manifest(self) -> list:
        return json.loads((self.assets / "sound_manifest.json").read_bytes().decode("utf8"))

    def tags(self) -> dict:
        return {e["tag"]: e for e in self.manifest() if "tag" in e}

    def test_installs_files_and_entries(self):
        r = self.run_install()
        self.assertEqual(r["files"], 4)
        for name in ("a.neutral.kokoro.marine.flat.1.mp3", "c.neutral.kokoro.operator.flat.1.mp3"):
            self.assertTrue((self.assets / install.nested_name(f"voice-{name}")).is_file())
        self.assertTrue((self.assets / "voice/a/neutral/kokoro/marine.flat.1.mp3").is_file())
        files = {e["filename"]: e for e in self.manifest() if "filename" in e}
        e = files["sound/voice/a/neutral/kokoro/marine.flat.1.mp3"]
        self.assertEqual((e["author"], e["license"], e["tags"], e["volume"]), ("A", "Apache 2.0 x", ["voice.marine.order.move"], {"min": 0.8, "max": 1.0}))
        # the operator's announcement joins the live tag entry; it gets no entry of its own
        self.assertEqual(files["sound/voice/c/neutral/kokoro/operator.flat.1.mp3"]["tags"], ["alert.under_attack"])
        self.assertNotIn("voice.operator.alert.under_attack", self.tags())

    def test_fallbacks(self):
        self.run_install()
        t = self.tags()
        self.assertEqual(t["voice.marine.order.move"]["use"], [])
        self.assertEqual(t["voice.scout.order.move"]["use"], [])  # has its own clip
        self.assertEqual(t["voice.scout.hit"]["use"], ["voice.marine.hit"])  # none: falls back to the default speaker
        self.assertEqual(t["voice.operator.order.move"]["use"], ["voice.marine.order.move"])
        for tag in ("voice.marine.hit", "voice.scout.hit", "voice.operator.order.move"):
            self.assertIs(t[tag]["positional"], False)

    def test_idempotent_and_keeps_other_entries(self):
        self.run_install()
        first = (self.assets / "sound_manifest.json").read_bytes()
        r = self.run_install()
        self.assertEqual(r["copied"], 0)
        self.assertEqual((self.assets / "sound_manifest.json").read_bytes(), first)
        text = first.decode()
        self.assertIn("\r\n", text)
        self.assertNotIn("\n\n", text.replace("\r\n", ""))
        for line in self.OTHER.split("\r\n"):  # every foreign entry is still there, character for character
            self.assertIn(line.rstrip(","), text)
        self.assertIn('"filename": "sound/other.mp3"', text)
        self.assertEqual((self.assets / "other.mp3").read_bytes(), b"other")

    def test_removes_stale_entries_and_files(self):
        self.run_install()
        self.set_clips({"b.neutral.kokoro.marine.flat.1.mp3": ["voice.marine.hit"]})
        self.run_install()
        self.assertFalse((self.assets / "voice/a").exists())  # emptied folders go too
        self.assertFalse((self.assets / "voice/c").exists())
        self.assertTrue((self.assets / "voice/b/neutral/kokoro/marine.flat.1.mp3").exists())
        names = [e["filename"] for e in self.manifest() if "filename" in e]
        self.assertEqual(sorted(names), ["sound/other.mp3", "sound/voice/b/neutral/kokoro/marine.flat.1.mp3"])
        t = self.tags()
        self.assertNotIn("voice.marine.order.move", t)  # no line of that name any more
        self.assertEqual(t["voice.scout.hit"]["use"], ["voice.marine.hit"])
        self.assertIn("voice.hit", t)  # a generic entry is not ours: it stays

    def test_the_three_sets_leave_each_other_alone(self):
        self.run_install()
        install.install(self.out, self.assets, [], prefix="chatter-")
        story = {"story.tutorial.m1.a": "campaign/training/01-x/a.plain.kokoro.pip.flat.1.mp3"}

        def record(tags: list, place: str):
            self.set_clips({"m1-a.plain.kokoro.pip.flat.1.mp3": tags})
            install.install(self.out, self.assets, [], prefix=install.STORY, place=lambda clip: place)

        record(list(story), story["story.tutorial.m1.a"])
        by_hand = self.assets / "campaign/training/siren.mp3"
        by_hand.write_bytes(b"siren")
        listed = self.assets / "campaign/training/01-x/horn.kokoro.x.flat.1.mp3"  # looks like a recording, listed by hand
        listed.write_bytes(b"horn")
        manifest = self.assets / "sound_manifest.json"
        entries = ('  {"filename": "sound/campaign/training/siren.mp3", "tags": ["story.tutorial.m1.siren", "ui.click"]},\r\n'
                   '  {"filename": "sound/campaign/training/01-x/horn.kokoro.x.flat.1.mp3", "tags": ["ui.click"]}')
        manifest.write_bytes(manifest.read_bytes().replace(b"[\r\n", b"[\r\n" + entries.encode() + b",\r\n", 1))
        voice = self.assets / "voice/a/neutral/kokoro/marine.flat.1.mp3"
        chatter = self.assets / "chatter/a/neutral/kokoro/marine.flat.1.mp3"

        record(list(story), "campaign/training/a.plain.kokoro.pip.flat.1.mp3")  # now shared: it moves up
        self.assertTrue((self.assets / "campaign/training/a.plain.kokoro.pip.flat.1.mp3").is_file())
        self.assertFalse((self.assets / story["story.tutorial.m1.a"]).exists())
        for kept in (by_hand, listed, voice, chatter):
            self.assertTrue(kept.is_file(), kept)
        self.assertIn(entries.encode(), manifest.read_bytes())  # text kept byte for byte

        self.set_clips({"b.neutral.kokoro.marine.flat.1.mp3": ["voice.marine.hit"]})
        self.run_install()  # the voice set drops its stale clips, not the others'
        self.assertFalse(voice.exists())
        for kept in (by_hand, listed, chatter, self.assets / "campaign/training/a.plain.kokoro.pip.flat.1.mp3"):
            self.assertTrue(kept.is_file(), kept)

    def test_campaign_placement(self):
        self.assertEqual(install.campaign_folder([("training", "01")]), "campaign/training/01")
        self.assertEqual(install.campaign_folder([("training", "01"), ("training", "01")]), "campaign/training/01")
        self.assertEqual(install.campaign_folder([("training", "01"), ("training", "02")]), "campaign/training")
        self.assertEqual(install.campaign_folder([("training", "01"), ("storyline", "01")]), "campaign")

    def test_choosing_a_take(self):
        self.assertEqual(pick_takes.misheard("Six Scouts, any more?", "6 scouts anymore"), 0.0)
        self.assertGreater(pick_takes.misheard("Tank ready. Back isn't.", "Tank ready."), 0.3)
        approved = [{"voice": [1.0, 0.0], "hz": 200.0}, {"voice": [0.96, 0.28], "hz": 250.0}]
        take = {"voice": [1.0, 0.0], "hz": 230.0, "seconds": 1.5, "heard": "Got one!"}
        best = pick_takes.judge("Got one!", take, approved)
        self.assertTrue(best["good"])
        for worse in ({"voice": [0.0, 1.0]}, {"hz": 450.0}, {"heard": "Got wound up."}, {"seconds": 9.0}):
            other = pick_takes.judge("Got one!", {**take, **worse}, approved)
            self.assertFalse(other["good"], worse)
            self.assertLess(other["score"], best["score"], worse)

    def test_unit_lines_in_the_casts_voices(self):
        cfg = {
            "units": {"who": {"scout": "pip", "drone": "seven", "operator": "control"}, "alert_wrap": "{uplink}",
                      "mood": {"pip": {"hurt": "Tense."}, "seven": {"robot": "Flat."}, "control": {"hurt": "Calm."}},
                      "tag_mood": {"groan": "Starting with a groan."}},
            "voices": {"profile": {"scout": {"emotions": ["hurt"]}, "drone": {"emotions": ["robot"]}, "operator": {}},
                       "emotion": {"hurt": {"prefixes": ["", "Uh...", "{groan}"]}},
                       "line": [{"id": "hit", "text": "{groan} I'm hit! {beep}", "tags": ["voice.hit"], "emotion": "hurt",
                                 "profiles": ["scout", "drone"], "speeds": [1.0, 1.01], "dropout": "weak"},
                                {"id": "op", "text": "Unit lost.", "tags": ["alert.unit_lost"], "emotion": "hurt",
                                 "profiles": ["operator"], "prefixes": [""]}]},
        }
        cast = {"profile": {w: {"voices": {"qwen": w.upper()}} for w in ("pip", "seven", "control")}}
        clips = units.clips_of(cfg, cast, {"beep", "uplink"})
        self.assertEqual([c["place"] for c in clips], [
            "voice/hit/hurt/plain/qwen.scout.1", "voice/hit/hurt/plain/qwen.scout.2",
            "voice/hit/hurt/uh/qwen.scout.1", "voice/hit/hurt/uh/qwen.scout.2", "voice/op/hurt/plain/qwen.operator.1"])
        first, second, prefixed, _, alert = clips
        self.assertEqual((first["text"], first["mood"], first["voice"]), ("I'm hit!", "Tense. Starting with a groan.", "PIP"))
        self.assertEqual((first["clip"]["text"], first["clip"]["dropout"]), ("I'm hit! {beep}", "weak"))
        self.assertNotEqual(first["offset"], second["offset"])  # another take, not the same one twice
        self.assertEqual(prefixed["text"], "Uh... I'm hit!")
        self.assertEqual((alert["clip"]["text"], alert["text"]), ("{uplink} Unit lost.", "Unit lost."))

    def test_the_same_line_in_two_missions_is_one_recording(self):
        def line(n: int, key: str, text: str):
            return {"id": f"m{n}-{key}", "tag": f"story.tutorial.m{n}.{key}", "who": "marlow", "delivery": "plain",
                    "text": text, "campaign": "training", "level": f"0{n}"}

        takes, place = tutorial.recordings([line(1, "lost", "Lost."), line(1, "hi", "Hi."), line(2, "lost", "Lost."),
                                            line(3, "lost", "Gone."), line(4, "gone", "Gone."), line(5, "lost", "Over."),
                                            line(6, "lost", "Over.")])
        self.assertEqual([t["id"] for t in takes], ["m1-lost", "m1-hi", "m3-lost", "m5-lost"])
        self.assertEqual(takes[0]["tags"], ["story.tutorial.m1.lost", "story.tutorial.m2.lost"])
        self.assertEqual(place("m1-lost.plain.kokoro.marlow.flat.1.mp3"), "campaign/training/lost.plain.kokoro.marlow.flat.1.mp3")
        self.assertEqual(place("m1-hi.a.mp3"), "campaign/training/01/hi.a.mp3")
        self.assertEqual(place("m3-lost.a.mp3"), "campaign/training/m3-lost.a.mp3")  # the name is taken


if __name__ == "__main__":
    unittest.main()
