import type { ClientMessage, ServerMessage } from '@wst/engine';
import { log } from './consoleLog';
import { net } from './netStats';

export interface ConnectionHandlers {
  open(): void;
  /** `retrying`: the connection will be re-established automatically. */
  close(retrying: boolean): void;
  json(msg: ServerMessage): void;
  binary(data: ArrayBuffer): void;
}

/** Server close code for "match full" / "no such room": retrying won't help. */
const REFUSED = 1013;
const MAX_RETRY_MS = 10_000;

/** Holds messages up on their way in or out, in order (dev tools: badNetwork.ts). `run` hands the message on. */
export type Hold = (way: 'in' | 'out', run: () => void) => void;

/**
 * Text frames carry JSON control messages; binary frames carry tick deltas.
 * A dropped connection is retried with backoff; the server recognises the
 * player by token and resends everything (welcome, snapshot, programs, tasks).
 */
export class Connection {
  private ws!: WebSocket;
  private attempts = 0;
  /** Set by the dev tools to act as a bad network; undefined: messages pass at once. */
  hold: Hold | undefined;

  constructor(
    private readonly url: string,
    private readonly h: ConnectionHandlers,
  ) {
    this.connect();
  }

  private connect(): void {
    log.debug(1, () => `socket: connecting to ${this.url.replace(/token=[^&]*/, 'token=…')} (attempt ${this.attempts + 1})`);
    const ws = (this.ws = new WebSocket(this.url));
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      log.debug(1, 'socket: open');
      net.opened();
      this.attempts = 0;
      this.h.open();
    };
    ws.onerror = () => {
      net.failed();
      log.debug(1, 'socket: error');
    };
    ws.onclose = (ev) => {
      const retrying = ev.code !== REFUSED;
      const wait = Math.min(MAX_RETRY_MS, 1000 * 2 ** this.attempts);
      log.debug(1, () => `socket: closed (code ${ev.code}${ev.reason ? `, "${ev.reason}"` : ''}); ${retrying ? `retrying in ${wait} ms` : 'refused, not retrying'}`);
      net.closed(retrying);
      this.h.close(retrying);
      if (retrying) {
        this.attempts++;
        setTimeout(() => this.connect(), wait);
      }
    };
    ws.onmessage = (ev: MessageEvent<string | ArrayBuffer>) => {
      // A message held up past the end of its connection is lost with it.
      if (this.hold) this.hold('in', () => ws === this.ws && ws.readyState === WebSocket.OPEN && receive(ev));
      else receive(ev);
    };
    const receive = (ev: MessageEvent<string | ArrayBuffer>): void => {
      if (typeof ev.data === 'string') {
        net.recvText(ev.data.length);
        log.debug(3, () => `socket <- text, ${(ev.data as string).length} chars`);
        this.h.json(JSON.parse(ev.data) as ServerMessage);
      } else {
        net.recvTick(ev.data.byteLength);
        log.debug(3, () => `socket <- binary tick, ${(ev.data as ArrayBuffer).byteLength} bytes`);
        this.h.binary(ev.data);
      }
    };
  }

  /** Cuts the link as a network fault would (not a refusal), so the reconnect logic runs. For the dev tools. */
  drop(): void {
    this.ws.close(4000, 'Dropped for testing');
  }

  send(msg: ClientMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) {
      log.debug(2, () => `socket -> ${msg.t}`);
      const text = JSON.stringify(msg);
      net.sent(text.length);
      const ws = this.ws;
      if (this.hold) this.hold('out', () => ws.readyState === WebSocket.OPEN && ws.send(text));
      else ws.send(text);
    } else {
      net.sendDropped();
      log.debug(2, () => `socket -> ${msg.t} dropped (not open)`);
    }
  }
}
