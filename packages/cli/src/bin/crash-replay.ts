/**
 * pnpm crash:replay <crash report> [--bundle <bundle.json or bundle.json.gz>]
 * Does again what failed in a tester's crash report (section 19, D-142): on the last good state,
 * and by playing the whole run. Exits 0 when the same error comes back. `--bundle` takes the
 * content of the build that crashed, kept under archive/<build id>/ by `pnpm desktop:build`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { ContentBundle } from '@mandate/content/schema';
import { createEngine, deserializeSave, reproduceCrash, type CrashReport } from '@mandate/core';
import { loadContent } from '@mandate/testkit';
import { parseArgs, str } from '../args';

const [file, ...rest] = process.argv.slice(2);
if (!file || file.startsWith('--')) {
  console.error('usage: pnpm crash:replay <crash report> [--bundle <bundle.json.gz>]');
  process.exit(2);
}
const report = JSON.parse(readFileSync(file, 'utf8')) as CrashReport;
if (report.format !== 'mandate-crash') {
  console.error('this is not a crash report');
  process.exit(2);
}

const archived = `archive/${report.build}/bundle.json.gz`;
const bundle = str(parseArgs(rest), 'bundle', existsSync(archived) ? archived : '');
const content = bundle
  ? (JSON.parse(
      (bundle.endsWith('.gz') ? gunzipSync(readFileSync(bundle)) : readFileSync(bundle)).toString(),
    ) as ContentBundle)
  : loadContent();

console.log(`build ${report.build}, ${report.at}, from the ${report.source}`);
console.log(`error ${report.error.name}: ${report.error.message}`);
console.log(`during ${report.during ? JSON.stringify(report.during) : 'nothing in the engine'}`);
console.log(`content ${bundle || 'of this checkout'}`);
if (content.rulesHash !== report.rulesHash)
  console.log(
    `WARNING: rules differ (report ${report.rulesHash}, here ${content.rulesHash}); pass --bundle`,
  );

const engine = createEngine(content, { validate: false, allowDebug: true });
const state = report.save ? deserializeSave(report.save, { content }).save.state : null;
const { fromState, fromStart } = reproduceCrash(engine, report, state);
console.log('on the last good state:', JSON.stringify(fromState));
console.log(
  `playing ${report.run?.commands.length ?? 0} commands from the start:`,
  JSON.stringify(fromStart),
);
process.exit(fromState.result === 'same' || fromStart.result === 'same' ? 0 : 1);
