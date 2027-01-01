/**
 * The third-party projects the game is built with, for the Credits screen. Keep this in step with the
 * package.json files; where the logos came from is in `logos/README.md`.
 */
import codemirror from './logos/codemirror.svg';
import lit from './logos/lit.svg';
import node from './logos/node.svg';
import pixijs from './logos/pixijs.svg';
import rete from './logos/rete.png';
import typescript from './logos/typescript.svg';
import vite from './logos/vite.svg';
import vitest from './logos/vitest.svg';

export interface BuiltWith {
  name: string;
  /** What the game uses it for. */
  use: string;
  url: string;
  license: string;
  logo?: string;
}

export const BUILT_WITH: readonly BuiltWith[] = [
  { name: 'PixiJS', use: 'Draws the battlefield', url: 'https://pixijs.com/', license: 'MIT', logo: pixijs },
  { name: 'CodeMirror', use: 'The unit code editor', url: 'https://codemirror.net/', license: 'MIT', logo: codemirror },
  { name: 'Rete.js', use: 'The unit flow editor', url: 'https://retejs.org/', license: 'MIT', logo: rete },
  { name: 'Lit', use: 'Flow editor components', url: 'https://lit.dev/', license: 'BSD-3-Clause', logo: lit },
  { name: 'TypeScript', use: 'The language it is written in', url: 'https://www.typescriptlang.org/', license: 'Apache-2.0', logo: typescript },
  { name: 'Node.js', use: 'Runs the game servers', url: 'https://nodejs.org/', license: 'MIT', logo: node },
  { name: 'Vite', use: 'Builds and serves the game', url: 'https://vite.dev/', license: 'MIT', logo: vite },
  { name: 'Vitest', use: 'Tests the game', url: 'https://vitest.dev/', license: 'MIT', logo: vitest },
];

/** Smaller parts, listed by name only. */
export const ALSO_BUILT_WITH: readonly BuiltWith[] = [
  { name: 'Lezer', use: 'Reads unit code', url: 'https://lezer.codemirror.net/', license: 'MIT' },
  { name: 'ws', use: 'WebSocket connections', url: 'https://github.com/websockets/ws', license: 'MIT' },
  { name: 'tsx', use: 'Runs TypeScript on the server', url: 'https://tsx.hirok.io/', license: 'MIT' },
  { name: 'SQLite', use: 'Match history', url: 'https://sqlite.org/', license: 'Public domain' },
];

/** The models and tools behind the recorded voices (`tools/voice/`). None of them runs in the game. */
export const VOICES_MADE_WITH: readonly BuiltWith[] = [
  { name: 'Qwen3-TTS VoiceDesign', use: 'speaks every voice, from a written description', url: 'https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', license: 'Apache-2.0' },
  { name: 'Whisper', use: 'checks that every word is heard', url: 'https://github.com/openai/whisper', license: 'MIT' },
  { name: 'Chatterbox', use: 'checks that a voice stays the same', url: 'https://github.com/resemble-ai/chatterbox', license: 'MIT' },
  { name: 'MLX and MLX-Audio', use: 'run the models', url: 'https://github.com/Blaizzy/mlx-audio', license: 'MIT' },
  { name: 'NumPy and SciPy', use: 'make the radio sound', url: 'https://scipy.org/', license: 'BSD-3-Clause' },
];
