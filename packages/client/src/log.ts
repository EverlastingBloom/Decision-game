/**
 * The game's own log (section 19, D-142): JSON lines in `logs/`, one file for each start, never
 * sent anywhere. It says what the program did, not what the world hides, so a tester can send it.
 * No line may hold the Windows user name or a full path: every text goes through `scrub`.
 */
import { BUILD_ID } from './build-id';
import type { Device } from './storage';

export type LogKind =
  | 'boot'
  | 'panic'
  | 'run.start'
  | 'run.load'
  | 'run.end'
  | 'save.ok'
  | 'save.fail'
  | 'storage'
  | 'cmd.refused'
  | 'longtask'
  | 'csp'
  | 'log.full'
  | 'error';

export interface LogLine {
  t: string;
  level: 'info' | 'warn' | 'error';
  kind: LogKind;
  build: string;
  run: string | null;
  tick: number | null;
  data: Record<string, unknown>;
}

const RING = 500;
const FLUSH_MS = 2000;
const FILES_KEPT = 10;
const FILE_LIMIT = 5 * 1024 * 1024;
const LOGS = 'logs/';

/** Home folders name the user: C:\Users\name, C:/Users/name, /home/name, escaped or not. */
const HOME = /([\\/]+(?:users|home|documents and settings)[\\/]+)[^\\/"'<>|:*?\r\n]+/gi;
export const scrub = (text: string): string => text.replace(HOME, '$1~');

/** A UTC time as a file name: 20261223-053000. */
export const stamp = (at: Date): string =>
  at
    .toISOString()
    .replace(/[-:]|\..*$/g, '')
    .replace('T', '-');

export class Log {
  /** Where the game stands, for every line. Set by whoever starts or leaves a run. */
  run: string | null = null;
  tick: number | null = null;
  private readonly ring: LogLine[] = [];
  private waiting: string[] = [];
  private file: string | null = null;
  private dev: Device | null = null;
  private written = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly now: () => Date = () => new Date()) {}

  write(kind: LogKind, data: Record<string, unknown> = {}, level: LogLine['level'] = 'info'): void {
    const line: LogLine = {
      t: this.now().toISOString(),
      level,
      kind,
      build: BUILD_ID,
      run: this.run,
      tick: this.tick,
      data,
    };
    const text = scrub(JSON.stringify(line));
    this.ring.push(JSON.parse(text) as LogLine);
    if (this.ring.length > RING) this.ring.shift();
    if (this.file === null && this.waiting.length >= RING) this.waiting.shift();
    this.waiting.push(text);
    if (level === 'error') void this.flush();
    else if (this.file !== null) this.timer ??= setTimeout(() => void this.flush(), FLUSH_MS);
  }

  last(n: number): LogLine[] {
    return this.ring.slice(-n);
  }

  /** Start writing to a new file, and remove the oldest. Failures stay out of the player's way. */
  async open(dev: Device): Promise<void> {
    this.dev = dev;
    this.file = `${LOGS}${stamp(this.now())}.jsonl`;
    try {
      const old = (await dev.backend.list(LOGS)).filter((f) => f.endsWith('.jsonl'));
      for (const f of old.slice(0, Math.max(0, old.length - (FILES_KEPT - 1))))
        await dev.backend.remove(f);
    } catch {
      // An old log more does no harm.
    }
    await this.flush();
  }

  flush(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const run = this.tail.then(async () => {
      const { dev, file } = this;
      if (!dev || !file || this.waiting.length === 0) return;
      const lines = this.waiting.join('\n');
      this.waiting = [];
      if (this.written > FILE_LIMIT) return;
      this.written += lines.length;
      const full = this.written > FILE_LIMIT ? `\n${JSON.stringify({ kind: 'log.full' })}` : '';
      // A log that cannot be written must not raise an error about itself.
      await dev.backend.append(file, lines + full).catch(() => undefined);
    });
    this.tail = run;
    return run;
  }
}

export const log = new Log();
