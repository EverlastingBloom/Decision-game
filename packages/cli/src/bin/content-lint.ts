/**
 * pnpm content:lint : validate and lint all content; prints errors and warnings.
 * Exit code 1 on any error (warnings do not fail until their rule is promoted).
 */
import { compileContent } from '@mandate/content/loader';

const r = compileContent();
for (const w of r.warnings)
  console.warn(
    `warn  [${w.rule}] ${w.file} ${w.path}: ${w.message}${w.suggestion ? `  (${w.suggestion})` : ''}`,
  );
for (const e of r.errors)
  console.error(
    `error [${e.rule}] ${e.file} ${e.path}: ${e.message}${e.suggestion ? `  (${e.suggestion})` : ''}`,
  );
console.log(`content:lint  errors=${r.errors.length} warnings=${r.warnings.length}`);
process.exit(r.errors.length > 0 ? 1 : 0);
