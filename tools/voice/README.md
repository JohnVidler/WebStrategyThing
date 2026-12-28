# Voice line generator

Pre-bakes spoken lines (movement acknowledgements, distress calls and the like) with one or more speech engines and
gives them a radio-chatter finish. It runs by hand, never in the game build or at runtime: the clips are committed
assets. `voices.yaml` is the single source of truth: lines, voices, emotions and which engines say them.

Engines (see "Engines" below): **Kokoro** (built in; calm read speech), **sample** (recorded files, for screams and
grunts) and any number of **exec** engines (a worker script in its own Python environment, for Orpheus, Chatterbox
and the like).

## One-time setup

Needs Python 3.11 to 3.14 (tested with 3.14; on 2026-12-27 the pinned `onnxruntime` had no build for 3.15). From the repository root:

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

## Interface beeps

`tools/voice/.venv/Scripts/python tools/voice/ui_beeps.py` (`.venv/bin/python` on macOS and Linux) writes the UI beeps to `assets/core/sound/ui/`, using the radio-event synthesiser; no model is needed. Their manifest entries are written by hand.

## Tutorial lines

```
npm run voice:tutorial -- --review  # record changed lines into out/tutorial only, to listen to first
npm run voice:tutorial              # record changed lines, install them, rebuild the levels
npm run assets:lock
```

The words live in `scripts/tutorial/m<n>.mjs`, beside the script that plays them; the cast (one described Qwen3-TTS voice each) and how they say each delivery are in `tutorial.yaml`. It needs `.venv-qwen` and `.venv-chatterbox` (see "Engines"). Each clip's length goes into `scripts/tutorial/voices.json`, and from there into the level, because the server times a line by its recording. A line whose words have changed since it was recorded plays silently, and a test fails, until this is run again. Clips are installed as `assets/core/sound/campaign/<campaign>/<level>/<line>.<delivery>.qwen.<character>.flat.1.mp3`; no other clip is touched. Lines with the same character, delivery and words are one recording with all their tags, kept in `campaign/<campaign>/` when two or more levels share it (and `campaign/` when two or more campaigns do); if two shared recordings would get the same name, the later one keeps its mission number (`m4-lost`).

The recorder owns the manifest entries under `campaign/` whose tags are all `story.tutorial.*`, and unlisted files there named like its recordings (`*.qwen.*.flat.*`, and the older `*.kokoro.*.flat.*`). Other sounds can be added to the `campaign/` folders by hand (give them a manifest entry): they are left alone.

## Unit voices and match alerts

```
npm run voice:units -- --review     # record changed lines into out/units only, to listen to first
npm run voice:units                 # record changed lines and install them
npm run assets:lock
```

The tutorial's cast says the lines of `voices.yaml` (Apple Silicon only, same setup as the tutorial's). `units.yaml` says who speaks for which speaker (Pip for `scout`, Tully for `marine`, Grist for `veteran`, Control for `operator`, Seven for `machine` and `drone`), how each emotion sounds, and what a `{groan}` or `{sigh}` becomes (Qwen has no such tags, so it is asked for in the mood). Match alerts open with Control's chime. The chosen takes are in `unit_takes.json`, which works like the tutorial's (below). A full run is about 800 clips and takes one to two hours; a run that is stopped goes on where it was, from the takes kept in `out/qwen-cache` (safe to delete, several hundred MB).

`npm run voice` and `npm run voice:install` still make and install the older Kokoro and Chatterbox set from the same lines: installing it replaces the cast's clips.

### Choosing takes

Qwen3-TTS makes a slightly different speaker on every take, so `pick_takes.py` makes 4 of each new or changed line (6 more if none is good) and keeps the best: every word is heard (Whisper), the speaker is close to the takes a person approved (Chatterbox's voice encoder), and the pitch is in their range. `tutorial_takes.json` stores the number of the take, which makes the same recording again on the same setup; `approved` holds each character's takes that a person chose, for comparison. Delete a line's entry to choose again, or change its `seed` to use another take from `out/takes/<line>.<seed>.wav`. `out/takes/results.json` has the measurements. The checks cannot judge acting: listen.

To change a character's description, approve takes for it first: put a few under `approved` in the file (`text`, the new `voice`, `mood`, `seed`). `line_mood` and `line_say` in `tutorial.yaml` direct one line, or respell a word the voice gets wrong.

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
  `engines`, and the end-of-line inflection settings (`inflections`, `inflect_mode`, `inflect_semitones`, `inflect_ms`, `inflect_hold_ms`).
- `engine`: engine definitions and tag maps (below).
- `radio`: filter presets (band-pass, soft clipping, hiss, key click and squelch tail, optional bit crush). `field`
  and `battered` suit the units' own radios; `comms` is a light link for a command-post voice; `machine` and `drone` add the
  robot effects (see "Robot voices").
- `profile`: a voice character: `voice` (Kokoro) and/or `voices` (per other engine), `options` (per engine), a `radio`
  preset (or `"none"`), `speeds` (each is one take) and `emotions` (the only emotions this speaker sounds).
- `emotion`: recipes (`speed`, `replace`, `prefixes`, `prefix_pause_ms`, `inflect_scale`, `inflections`, `engines`, `options`).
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

### Qwen3-TTS (Apple Silicon)

[Qwen3-TTS VoiceDesign](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign) (1.7B, Apache 2.0 on its model card, checked 2026-12-27) makes a speaker from a description in plain words and takes a mood per line. Used for the tutorial, the unit voices and the match alerts. It runs on MLX, about 2 s a clip on an M6; the setup is in `requirements-qwen.txt`, the worker is `workers/qwen_worker.py`, and the models go in `models/hf`. A profile's voice for it is the description; `options: { qwen: { mood, seed } }` say how the line is said and which take to use.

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

- `pitch` (default): after synthesis, the pitch of the **last voiced syllable only** is bent by `inflect_semitones`. The bend
  eases in over `inflect_ms` (default 300) and is at full size `inflect_hold_ms` (default 120) before the voice stops, then
  holds, so the tick is audible on the last syllable rather than only in its final fraction of a second. The end of the voice is found from the audio (the last sample above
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

## Unit voice lines: speakers, tags and the line pool

`voices.yaml` holds the whole pool of unit lines (orders, done, hit, badly hurt, death, select, spawn, out of power ...)
and the operator's announcements. The decisions behind it:

- **A speaker is a profile.** `marine`, `veteran`, `scout` (a second female voice, British), `operator` (human, Kokoro and, for some lines, Chatterbox), `machine`
  (heavy robots: the Hive) and `drone` (light flyers). The voice is chosen by the unit's script in the game, not by its
  class, so any unit can use any speaker.
- **Tags are written once.** A line tagged `voice.order.move` becomes `voice.<profile>.order.move` for each profile
  that says it (`voice.marine.order.move`, `voice.drone.order.move` ...), so a unit's speaker is in the tag. Tags
  that do not start with `voice.` (the operator's `alert.*`, `building.*`, `match.*`) are used as written.
- **Characters stay consistent through `emotions` on the profile.** A line's emotions outside the speaker's list are not
  made for it: the marine is `neutral`, `eager` and `panicked`, the veteran `neutral`, `bored`, `tired`, `annoyed`, `concerned` and `panicked`, the
  scout `neutral`, `eager`, `annoyed`, `concerned` and `panicked`, the operator `neutral`, the robots only `robot`. That also keeps wording apart: robot lines are `emotion: "robot"` (so only the robots get them) and human
  lines never get the robots. `profiles` narrows a line further (the Hive-only and drone-only lines).
- **Chatterbox-only lines** (anything with `{groan}`, `{sigh}`, `{fear}`, `{gasp}`, `{angry}`) pull in `<<: *cb`, which limits them to the
  marine, veteran and scout (the ones with a Chatterbox voice we use for barks) and makes them flat.
- **Shared settings** live under `_defs` as YAML anchors (`&cb`, `&robot`); the generator ignores that key.

A robot taking damage glitches (`dropout: "glitch"`), and a robot's death is only a chunk of static: those lines cut at 0 ms, so
no words are heard. Counting everything, a full run makes about 800 clips, almost all from Kokoro (seconds each); the Chatterbox ones
take about five seconds each on a CPU. Keep unit lines under about 1.5 s: a unit may speak again after 2 s.

### Tempo variance, panic and losing signal

- **Tempo.** Each clip has a centre tempo (the profile's `speeds` entry times the emotion's `speed`), and each recording draws
  its own from `tempo_jitter` either side (`meta`, or per emotion or line; default 0.06 = 6 per cent). The draw comes from the
  clip's name, so a rerun makes the same clip. An engine with no speed control of its own (Chatterbox, marked `tempo: "stretch"`)
  is time-stretched afterwards without changing the pitch; its profile `speeds` then only vary the take.
- **`panicked`** is the emotion for every hit, badly-hurt and death line (fast, clipped, a wide tempo range). Only the marine,
  veteran and scout have it, so the operator and the robots never say those lines.
- **`dropout`** (a table of presets; a line or emotion names one with `dropout: "failing"`) is losing the signal: the voice is
  cross-faded with static by a random, wandering amount over a steady bed, and the clip ends in static. `weak` is for low
  energy, `failing` for out of power, `glitch` (a fast flicker) for a robot taking damage. See the comment above `dropout:`.
- **Up/down ticks are off** (`meta.inflections: ["flat"]`): they added little. The machinery is still there (list `up` and `down` in
  `meta.inflections` to bring them back), but every clip is now `.flat.`.

### Robot voices

In `npm run voice`, the `machine` and `drone` speakers are Kokoro only (a Chatterbox clone adds humanity, and its groans and sighs break the
machine character), with the `robot` emotion (no tick, no exclamations or questions) and a radio preset that adds, in
this order, before the distortion: `decimate_hz` (hold samples at a lower rate, grainy), `vocoder` (`bands`, `carrier`
`saw` or `square`, `carrier_hz`, `mix`: the speech shapes a fixed-pitch buzz, which flattens the pitch that Kokoro cannot flatten
itself), `ring` (`hz`, `mix`) and `comb` (`ms`, `feedback`). The built-in events `{chirp}`, `{servo}` (a `sweep` kind: a
gliding tone, with `f0_hz`, `f1_hz`, `ms`, `wobble_hz`, `wobble_depth`) and `{ping}` give the robots their own blips. The starting values
and the two Kokoro voices (`am_onyx`, `af_sky`) are untuned: nothing was listened to, so audition (`--list-voices`) and adjust.

## Background chatter

The radio traffic behind the menus is a separate set, kept under `chatter/`, so it can be remade without the unit voices:

```
npm run voice:chatter -- --review   # record changed lines into out/chatter only, to listen to first
npm run voice:chatter               # record changed lines and install them
npm run assets:lock
```

The lines and their radios are in `chatter.yaml`, the takes in `chatter_takes.json`. The speakers are in `cast.yaml`, the register of every Qwen3-TTS voice made for the game: look there before writing a new one, and add it there.

## Adding clips to the game

```
npm run voice            # make (or update) the clips in tools/voice/out/
npm run voice:install    # copy them into the game and write their manifest entries
npm run assets:lock      # record the new files in assets.lock.json
```

`voice:install` (`install.py`) copies each clip into `assets/core/sound/voice/` (chatter into `chatter/`): the first
three dot-separated parts of the clip name become folders (`armour-holding.panicked.kokoro.marine.flat.1.mp3` is
installed as `voice/armour-holding/panicked/kokoro/marine.flat.1.mp3`; a clip with a spoken prefix has it as the third
folder). It then rewrites `assets/core/sound/sound_manifest.json`:

- one file entry per clip, with the `tags`, `volume` and `pitchVariance` from the config and the credit of the engine
  that made it (`author`, `license`, `url` under the engine in `voices.yaml` replace those of `meta`: Kokoro-82M is
  Apache 2.0, Chatterbox Turbo is MIT and its clips carry the inaudible Perth watermark);
- a tag entry (`positional: false`) for every speaker x line. A speaker with no clip for a line **uses** the default
  speaker's tag (`voice.marine.<line>`), so a missing voice is never silent; a line the default speaker lacks too stays empty;
- the operator's announcements (`alert.*`, `building.*`, `match.*`) are just files carrying those tags, so they join
  whatever sounds the tag already has (at the time of writing none).

It is idempotent: it owns the files under `voice/` and the tag entries `voice.<profile>.<line>`, replaces them on every run
and removes stale ones (and folders that leaves empty); every other entry is left as it was, character for character (line endings included). The old
generic `voice.<line>` entries are not touched and nothing plays them any more.
Check each engine's and each voice's licence before shipping its output (Kokoro's is Apache 2.0, Chatterbox's MIT; others
differ), and record recordings' sources in the entry's `author`/`url`. Tests: `InstallTests` in `test_generate.py`.
