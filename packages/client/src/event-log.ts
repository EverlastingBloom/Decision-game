/**
 * Every event of a run, one line each, beside its saves (section 19: `saves/<run>.events.jsonl`).
 * It holds the hidden truth, so no screen reads it: it is for the Run Report and for debugging.
 * It goes when the last save of its run has gone (saves.ts).
 */
import { eventsToNdjson, type GameEvent } from '@mandate/core';
import { eventFile } from './saves';
import type { Device } from './storage';

const FLUSH_MS = 2000;

export class EventLog {
  private waiting = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tail: Promise<void> = Promise.resolve();

  constructor(
    private readonly runId: string,
    private readonly dev: Device,
  ) {}

  write(events: readonly GameEvent[]): void {
    this.waiting += eventsToNdjson(events);
    this.timer ??= setTimeout(() => void this.flush(), FLUSH_MS);
  }

  /** A loaded save goes on from an earlier point: what follows replaces what came after it. */
  loadedAt(tick: number): void {
    this.waiting += `{"kind":"@loaded","tick":${tick}}\n`;
  }

  flush(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.tail = this.tail.then(async () => {
      const text = this.waiting.trimEnd();
      this.waiting = '';
      if (text) await this.dev.backend.append(eventFile(this.runId), text).catch(() => undefined);
    });
    return this.tail;
  }
}
