import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/args';

describe('parseArgs', () => {
  it('reads --key value, --key=value and --flag', () => {
    // `--pack=x` used to be dropped in silence, and the run measured the default nation instead.
    expect(parseArgs(['--runs', '40', '--pack=fragile_republic', '--check'])).toEqual({
      runs: '40',
      pack: 'fragile_republic',
      check: true,
    });
  });
});
