// Runs the server and client dev processes side by side with prefixed output.
// Ctrl+C (or either process exiting) stops both.
import { spawn } from 'node:child_process';

// The hub runs beside the server on this machine only; set these yourself to use another one.
const hubPort = process.env.WST_HUB_PORT ?? '8090';
const hubEnv = { WST_HUB_URL: process.env.WST_HUB_URL ?? `http://localhost:${hubPort}`, WST_HUB_TOKEN: process.env.WST_HUB_TOKEN ?? 'dev-hub-token' };

const tasks = [
  { name: 'server', colour: 34, workspace: '@wst/server', env: { WST_PUBLIC_URL: process.env.WST_PUBLIC_URL ?? 'http://localhost:5173', ...hubEnv } },
  { name: 'client', colour: 32, workspace: '@wst/client' },
  { name: 'hub', colour: 35, workspace: '@wst/hub', env: { ...hubEnv, PORT: hubPort, HOST: process.env.HOST ?? 'localhost' } },
];

const children = tasks.map(({ name, colour, workspace, env }) => {
  // A single command string: shell mode is needed for npm.cmd on Windows, and Node deprecates shell + args array.
  const child = spawn(`npm run dev -w ${workspace}`, { shell: true, stdio: ['inherit', 'pipe', 'pipe'], env: { ...process.env, WST_DEV_TOOLS: '1', ...env } }); // WST_DEV_TOOLS: the server obeys the client's Dev Options menu
  const prefix = `\x1b[${colour}m[${name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let buffered = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      const lines = (buffered + chunk).split(/\r?\n/);
      buffered = lines.pop() ?? '';
      for (const line of lines) out.write(prefix + line + '\n');
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    console.log(`${prefix}exited with code ${code}`);
    shutdown(code ?? 0);
  });
  return child;
});

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill();
  process.exitCode = code;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
