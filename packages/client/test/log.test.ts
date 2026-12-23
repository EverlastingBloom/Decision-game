/** The log (D-142): lines a tester can send, kept small, and quiet about its own failures. */
import { describe, expect, it } from 'vitest';
import { Log, scrub, stamp } from '../src/log';
import { Device, memoryBackend } from '../src/storage';
import { broken } from './backends';

const at = new Date('2026-12-23T05:30:00.123Z');

describe('the log', () => {
  it('holds no user name, however the path is written', () => {
    for (const path of [
      'C:\\Users\\Jane Doe\\AppData\\x.js',
      'C:\\\\Users\\\\Jane Doe\\\\AppData',
      'file:///C:/Users/Jane Doe/x.js:1:2',
      '\\\\?\\C:\\Users\\Jane Doe',
      '/home/Jane Doe/x',
    ])
      expect(scrub(path)).not.toContain('Jane');
    const log = new Log();
    log.write('error', { stack: 'at f (C:\\Users\\Jane Doe\\game\\x.js:1:2)' });
    expect(JSON.stringify(log.last(1))).not.toContain('Jane');
    expect(log.last(1)[0]?.data['stack']).toContain('x.js:1:2');
  });

  it('writes one line of JSON for each entry, from before the file was open too', async () => {
    const dev = new Device(memoryBackend());
    const log = new Log(() => at);
    log.write('boot', { a: 1 });
    log.run = 'r1';
    log.tick = 4;
    await log.open(dev);
    log.write('error', { b: 'x\ny' }, 'error');
    await log.flush();
    const lines = ((await dev.backend.read('logs/20261223-053000.jsonl')) ?? '').trim().split('\n');
    expect(lines.map((l) => JSON.parse(l) as unknown)).toMatchObject([
      { t: at.toISOString(), level: 'info', kind: 'boot', run: null, tick: null, data: { a: 1 } },
      { level: 'error', kind: 'error', run: 'r1', tick: 4, data: { b: 'x\ny' } },
    ]);
  });

  it('keeps ten files, 500 lines in memory, and 5 MB in a file', async () => {
    const dev = new Device(memoryBackend());
    for (let i = 10; i < 25; i++) await dev.backend.write(`logs/202601${i}-000000.jsonl`, 'x');
    await dev.backend.write('logs/panic.txt', 'kept');
    const log = new Log(() => at);
    await log.open(dev);
    const big = 'x'.repeat(100_000);
    for (let i = 0; i < 520; i++) log.write('longtask', { i, pad: i < 100 ? big : '' });
    for (let i = 0; i < 100; i++) {
      log.write('longtask', { pad: big });
      await log.flush();
    }
    const files = await dev.backend.list('logs/');
    expect(files).toHaveLength(10 + 1);
    expect(files[0]).toBe('logs/20260116-000000.jsonl');
    expect(log.last(1000)).toHaveLength(500);
    const text = (await dev.backend.read('logs/20261223-053000.jsonl')) ?? '';
    expect(text.trimEnd().endsWith('{"kind":"log.full"}')).toBe(true);
  });

  it('says nothing to the player when it cannot be written', async () => {
    const dev = new Device({
      ...broken(memoryBackend(), 'full'),
      append: () => Promise.reject(new Error('full')),
    });
    const heard: unknown[] = [];
    dev.listen((e) => heard.push(e));
    const log = new Log();
    await log.open(dev);
    log.write('error', {}, 'error');
    await log.flush();
    expect(heard).toEqual([]);
  });

  it('names files by UTC time', () => expect(stamp(at)).toBe('20261223-053000'));
});
