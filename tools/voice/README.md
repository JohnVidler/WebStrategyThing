# Voice line generator

Pre-bakes spoken lines (movement acknowledgements, distress calls and the like) with one or more speech engines and
gives them a radio-chatter finish. It runs by hand, never in the game build or at runtime: the clips are committed
assets. `voices.yaml` is the single source of truth: lines, voices, emotions and which engines say them.

Engines (see "Engines" below): **Kokoro** (built in; calm read speech), **sample** (recorded files, for screams and
grunts) and any number of **exec** engines (a worker script in its own Python environment, for Orpheus, Chatterbox
and the like).

## One-time setup

Needs Python 3.11 or later (tested with 3.14). From the repository root:

```
py -3.14 -m venv tools/voice/.venv
tools/voice/.venv/Scripts/python -m pip install -r tools/voice/requirements.txt
```

Download the Kokoro model (about 350 MB) into `tools/voice/models/` (git-ignored):

```
B=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
curl -L -o tools/voice/models/kokoro-v1.0.onnx $B/kokoro-v1.0.onnx
curl -L -o tools/voice/models/voices-v1.0.bin  $B/voices-v1.0.bin
```

Checked SHA-256 (2026-12-24): `kokoro-v1.0.onnx` `7d5df8ec...36a6c5`, `voices-v1.0.bin` `bca610b8...fbf7d`.

## Use

```
npm run voice                       # generate everything in voices.yaml
npm run voice -- --only moving      # one line (repeatable)
npm run voice -- --profile marine   # one profile (repeatable)
npm run voice -- --engine kokoro    # one engine (repeatable)
npm run voice -- --force            # redo clips even if nothing changed
npm run voice -- --list-voices      # Kokoro voice ids
```

Output goes to `tools/voice/out/` (git-ignored): the clips (a full run removes ones that no longer match the config),
`review.html` (open it in a browser to audition every clip side by side) and `sound_manifest.fragment.json` (ready-made
entries for `assets/core/sound/sound_manifest.json`, with the `tags` from the config). Unchanged clips are skipped, so
editing one line only regenerates that line. `--only`, `--profile` and `--engine` limit what is synthesised; the review
page and manifest always cover every clip that exists.

Tests for the engine plumbing (no model needed): `tools/voice/.venv/Scripts/python -m unittest discover -s tools/voice -p "test_*.py"`.
They are not part of `npm test`.

## Config (`voices.yaml`)

YAML. Quote text (a bare `yes`, `on`, `...` or `{x}` is not the string you meant; the loader rejects non-string text).

- `meta`: author/licence/URL written into the manifest entries, output format, peak level, per-play volume, the default
  `engines`, and the end-of-line inflection settings (`inflections`, `inflect_mode`, `inflect_semitones`, `inflect_ms`).
- `engine`: engine definitions and tag maps (below).
- `radio`: filter presets (band-pass, soft clipping, hiss, key click and squelch tail, optional bit crush). `field`
  and `battered` suit the units' own radios; `comms` is a light link for a command-post voice.
- `profile`: a voice character: `voice` (Kokoro) and/or `voices` (per other engine), `options` (per engine), a `radio`
  preset (or `"none"`) and `speeds`. Each speed is one take.
- `emotion`: recipes (`speed`, `replace`, `prefixes`, `prefix_pause_ms`, `inflect_scale`, `engines`, `options`).
- `line`: a list of `id`, `text`, `tags` (sound-manifest tags, see `SOUND_EVENTS.md`), and optionally `emotion` (a name or
  a list), `engines`, `text_for`, `profiles`, `samples`, `speeds`, `inflections` and the per-line overrides.

Every clip is made for each combination of emotion x engine x prefix x profile x speed x inflection, and carries the
line's tags. The game picks at random among the clips on a tag, so that pick also chooses the engine, take and inflection.

Clips are named `<line id>.<emotion>[.<prefix>].<engine>.<profile>.<inflection>.<take>.<ext>` (the prefix part appears when
the emotion or line has `prefixes`; no prefix is "plain"). The static is seeded from the clip's settings, so a rerun gives
identical audio.

## Engines

Which engines say a line: the line's `engines`, else its emotion's, else `meta.engines` (default `["kokoro"]`). Each one
makes its own clips, so the same line can be rendered by several engines to compare or to mix.

- **kokoro** (built in): calm read speech from Kokoro-82M. It reads "ugh" literally and cannot sigh, groan or shout.
- **sample** (built in): recorded files. A line lists them as `samples` (paths relative to `tools/voice/`), one take each;
  `text` is just the transcript. They get the profile's radio filter and the inflection, so they match the generated voices.
  Replace a file and only its clips are remade.
- **exec**: any other engine, as a worker script in its own environment (`type: "exec"`, `command: [...]`).

### Chatterbox (CPU)

[Chatterbox Turbo](https://huggingface.co/ResembleAI/chatterbox-turbo) (350M) is the engine for sounds Kokoro cannot make: groans, sighs, gasps, coughs and laughs, plus delivery tags such as `[angry]` and `[fear]`. It runs on CPU: about 40 s to
load, then about 5 s a clip on a 12-thread desktop. Its own venv (`requirements-chatterbox.txt` has the steps; torch comes
from the CPU wheel index), worker `workers/chatterbox_worker.py`, engine entry `chatterbox` in `voices.yaml`.

- **Licence** (checked 2026-12-24 from the project's pages, which were read by a model, not byte for byte): the code is
  MIT, and the Hugging Face cards for the Turbo and base weights show `license: mit`. Resemble retired the project in
  August 2026 (public archive, no support), so versions are pinned. Re-read the model card and `LICENSE` before shipping.
- **Watermark:** every output carries Resemble's inaudible "Perth" watermark, designed to survive MP3. It is not a
  licence term, but the clips are detectably AI-generated.
- **Voices:** Turbo has one built-in voice (`default`) and clones others from a reference recording of more than 5 s.
  `python tools/voice/make_refs.py` (Kokoro venv) writes `refs/<voice>.wav` from the Kokoro voices, so each profile keeps its
  character and no one's real voice is involved. Profiles point at them with `voices: { chatterbox: "refs/am_michael.wav" }`.
- **Controls:** Turbo ignores `exaggeration` and `cfg_weight` and has no speed control. `options: { chatterbox: { temperature,
  top_p, top_k, repetition_penalty, seed } }` are passed on. Sampling is seeded from the job, so a rerun repeats; the job's
  `speed` only changes the seed, so listing two `speeds` gives two different takes.
- **Tags:** exactly 19 special tags, read from the tokenizer (IDs 50257 to 50275) and listed in the header of `voices.yaml`
  as a reference: sounds (groan, sigh, gasp, cough, laugh, chuckle, sniff, clear throat, shush), delivery (angry, fear,
  surprised, crying, happy, sarcastic, whispering, dramatic) and style (narration, advertisement). Any other bracketed
  word, such as `[shout]`, is not a tag and is read aloud. Whether the model performs each tag convincingly is for the
  ear: try them and keep what works.
- **Workaround:** the worker casts `librosa.resample` to float32, because chatterbox-tts 0.1.7 fails to prepare a reference
  recording with the newer numpy and librosa that Python 3.14 installs. It lives in the worker, not in the package.
- **Storage:** the model downloads into the Hugging Face cache (`~/.cache/huggingface`); the venv is about 1.5 GB.

### Sounds: `{groan}`, `{sigh}`, ...

Write a non-word once, in the line text or a prefix, as `{groan}`. Each engine's `tags` map says how it writes that sound
(`tags: { groan: "<groan>" }`). An engine with no mapping for a marker **skips that clip** (`on_unsupported: "skip"`, the
default) or drops the marker and says the rest (`"strip"`). So `prefixes: ["", "{groan}"]` gives every engine the plain
line and the engines that can groan also the groaning one. Use `text_for: { engine: "..." }` to word a line differently
for one engine. The sounds an engine really supports are whatever its model supports; the tag names are yours.

### Adding an engine

1. Make a separate venv for it (`py -3.11 -m venv tools/voice/.venv-orpheus`) and install the engine there; the models
   are large and `torch` versions clash, which is why engines do not share Kokoro's environment.
2. Write `tools/voice/workers/<name>.py` that follows the contract in `workers/tone.py`: it receives one JSON file
   (`jobs.json`) listing jobs `{id, text, voice, speed, options, out}` plus the engine's config, loads the model once,
   writes each job's audio to its `out` path as a WAV (any rate, mono or stereo; it is resampled to 24 kHz), and exits
   non-zero on failure. `generate.py` batches all the work for an engine into one worker run.
3. Define it under `engine:` with `type: "exec"`, `command` (paths under `tools/voice/` are resolved for you), optional
   `timeout_s`, and its `tags`; give each profile a voice under `voices:` and list the engine on the lines or emotions.

`workers/tone.py` writes a tone per job instead of speech; the tests use it to check the protocol.

### Radio events and static

`{beep}`, `{squelch}` and `{static}` in a line's `text` are not spoken: the generator makes them itself (no engine needed)
and places them where they stand, so `"{beep} Moving out. {squelch}"` is a beep, the speech, then the burst of noise as the
transmission ends. The speech around an event is voiced as separate pieces. They are named presets under `event:` in
`voices.yaml`: override the built-in three, or add your own with a `kind` (`beep`, `squelch` or `static`), for example
`roger` (a two-tone chirp, `freqs_hz: [1500, 1100]`) used as `{roger}`. An event wins over an engine tag with the same
name. Levels are relative to the loudest speech in the clip, and the profile's radio filter applies to events too. Events
go in `text`, not in `prefixes`.

**Static** (the `{static}` event, and the burst after a cut-off line, which uses the same settings with a `static_` prefix
on `ms` and `db`):

- length: `ms` / `static_ms` is a number, or `[min, max]` for a different length on every take;
- `level_db`: the loudest point, relative to the voice; `tail_db` (default -26): where it has died away to by the end. Raise
  it (say -12) for a long burst that keeps a steady bed of noise;
- steps: from `steps_from_ms` (600) on, the level moves in steps, each `step_ms` long (`[150, 450]`) and up to `step_db`
  (9) down, with short ramps between, as if other traffic were keying up on the channel. Short bursts are not affected;
  `steps: false` turns it off;
- `crackle` (true) adds pops.

### Cut-off lines (`cut`)

For a line that is cut off by the signal dropping ("It's gonna... it's gonna BL-<static>"), give the line a `cut`:

```yaml
- id: "blow-cut-off"
  text: "{fear} It's gonna... it's gonna blow!"
  engines: ["chatterbox"]
  cut:
    at: "It's gonna... it's gonna bl"   # what is heard before the cut
    static_ms: 500
    jitter_ms: 60                       # each take cuts a little earlier or later
```

Engines give no word timings, so `at` is turned into a position by how much speech it is (its letters, a little extra for
each "...", and `{tags}` and radio events not counted) as a fraction of the line's speech, found piece by piece when
events split it up. Anything after the cut, such as a closing `{squelch}`, is dropped. Checked against real timing it lands
within about 100 ms, which is the difference between "bl" and "blo": listen, then nudge with `ms` (milliseconds after the
line starts) or `fraction`, or add `jitter_ms`. After a leading *sound* such as `{groan}`, which takes time but no letters,
use `ms`. The voice is faded out over `fade_ms` (3) and followed by `static_ms` (450) of band-limited static that starts at
`static_db` (-9) relative to the voice and dies away, with `crackle` (true) adding pops; the profile's radio filter and
squelch then apply on top. `static_ms` can be a `[min, max]` range, and the static takes all the settings above (`tail_db`,
steps and so on), so a long cut-off can leave a stepping bed of "other traffic". A cut line has no end of the line to bend, so it is made once, flat. The log prints where each
clip was cut. Every setting is listed in the header comment of `voices.yaml`.

### Inflection (up-tick / down-tick)

Most engines have no prosody control, so there are two ways to give a line a rising or falling end (`meta.inflect_mode`, or
`inflect_mode` on a line). Every clip is made as "up" and "down" (and optionally "flat").

- `pitch` (default): after synthesis, the pitch of the **last voiced syllable only** is bent by `inflect_semitones` over
  the `inflect_ms` before the voice stops. The end of the voice is found from the audio (the last sample above
  `voiced_db` of the peak), so trailing breath is ignored, and everything before the bend is exactly what the engine made.
  Lines ending on a stop or hiss ("target") have little voiced sound to bend; raise the settings if the tick is hard to hear.
- `text`: no audio processing. "up" ends the line in "?" and "down" in ".", so the engine's own intonation does the work.
  Natural, but "up" can come out as a genuine question. Not available to the sample engine (it uses `pitch`).

Pitch-shifting the whole line was tried and removed (it sounded wrong), and the config refuses `pitch`/`drift`.

### Emotion

An emotion is a recipe built from what engines respond to: `speed` (tempo), `replace` (text swaps before synthesis,
e.g. `"!"` to `"."` takes the punch out, `"..."` to `"."` makes it curt, `"."` to `"..."` trails off), `prefixes` (spoken
before the line), `prefix_pause_ms` (silence after a prefix), `inflect_scale` (scales the tick), and per-engine `options`
for engines that have their own emotion controls. Each prefix is its own synthesis, joined to the line with an explicit
pause, so its intonation does not bleed into the line, and each makes its own set of clips. `""` in the list is the plain
line. A line can set its own `prefixes` and `prefix_pause_ms`, which replace the emotion's. Defined: neutral, bored, tired,
annoyed, concerned, eager. A line can name several emotions to get a set of clips for each.

## Adding clips to the game

Nothing is wired in automatically. When you are happy with the clips: copy them to `assets/core/sound/voice/`, add their
entries from the fragment to `assets/core/sound/sound_manifest.json`, then run `npm run assets:lock`.
Generated speech has no per-file attribution to carry, but keep the `meta` licence text in the entries. Check each engine's
and each voice's licence before shipping its output (Kokoro's is Apache 2.0; others differ), and record recordings'
sources in the entry's `author`/`url`.
