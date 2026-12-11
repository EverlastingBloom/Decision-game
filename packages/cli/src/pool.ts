/**
 * A process pool for the sim harnesses (D-110). The script forks copies of itself as workers
 * (same file, same arguments, same tsx loader). Each worker builds its own engine once and plays
 * one game per job. Results come back keyed by job index, so a report is identical to a
 * sequential run whatever the number of workers. `--jobs 1` runs everything in-process.
 */
import { fork, type ChildProcess } from 'node:child_process';
import { availableParallelism } from 'node:os';

const WORKER_ENV = 'MANDATE_POOL_WORKER';

/** True inside a forked worker: serve jobs instead of running the report. */
export function isPoolWorker(): boolean {
  return process.env[WORKER_ENV] === '1';
}

/**
 * Default worker count: one per physical core, taken as half the logical cores. On the dev laptop
 * (8 cores, 16 threads) 8 workers ran sim:balance 3.8x faster than 1, and 15 only 2.7x: the
 * second thread of a core and the lower all-core turbo cost more than they give.
 */
export function defaultJobs(): number {
  return Math.max(1, Math.floor(availableParallelism() / 2));
}

interface JobMessage<J> {
  i: number;
  job: J;
}
interface ResultMessage<R> {
  i: number;
  result?: R;
  error?: string;
}

/** In a worker: answer each job with `handle` until the parent disconnects. */
export function serveJobs<J, R>(handle: (job: J) => R): void {
  process.on('message', (m: JobMessage<J>) => {
    let reply: ResultMessage<R>;
    try {
      reply = { i: m.i, result: handle(m.job) };
    } catch (e) {
      reply = { i: m.i, error: e instanceof Error ? (e.stack ?? e.message) : String(e) };
    }
    process.send?.(reply);
  });
}

/** Run every job, on `workers` forked processes (or in-process for 1), results in job order. */
export function runPool<J, R>(
  jobs: readonly J[],
  workers: number,
  handle: (job: J) => R,
): Promise<R[]> {
  if (workers <= 1 || jobs.length <= 1) return Promise.resolve(jobs.map(handle));
  const script = process.argv[1];
  if (!script) throw new Error('pool: cannot find the running script');
  const results = new Array<R>(jobs.length);
  let next = 0;
  let done = 0;
  return new Promise<R[]>((resolve, reject) => {
    let failed = false;
    const kids: ChildProcess[] = [];
    const fail = (err: Error): void => {
      if (failed) return;
      failed = true;
      for (const k of kids) k.kill();
      reject(err);
    };
    const feed = (k: ChildProcess): void => {
      if (failed) return;
      if (next < jobs.length) {
        const i = next++;
        k.send({ i, job: jobs[i] as J } satisfies JobMessage<J>);
      } else k.disconnect();
    };
    const count = Math.min(workers, jobs.length);
    for (let n = 0; n < count; n++) {
      const k = fork(script, process.argv.slice(2), {
        env: { ...process.env, [WORKER_ENV]: '1' },
        execArgv: process.execArgv,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      });
      kids.push(k);
      k.on('message', (m: ResultMessage<R>) => {
        if (m.error !== undefined) return fail(new Error(`job ${m.i} failed:\n${m.error}`));
        results[m.i] = m.result as R;
        done++;
        if (done === jobs.length) resolve(results);
        feed(k);
      });
      k.on('error', fail);
      k.on('exit', (code) => {
        if (code !== 0 && done < jobs.length) fail(new Error(`a worker exited with code ${code}`));
      });
      feed(k);
    }
  });
}
