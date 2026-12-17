/**
 * D-123: flag keys read as their kind, the act they name, and who they are about; ids the view
 * cannot name still read as names, never raw ids.
 */
import { describe, expect, it } from 'vitest';
import { flagLabel } from '../src/ledger';
import { GameSession } from '../src/session';

const v = new GameSession({ seed: 3 }).snapshot().view;
const someone = v.actors.find((a) => a.id !== v.player.actorId);

describe('flagLabel', () => {
  it('names the act and the person in an exposed flag', () => {
    const leak = v.verbs.catalog.find((c) => c.id === 'leak');
    expect(someone && leak).toBeTruthy();
    const label = flagLabel(v, `exposed:leak:${someone!.id}`);
    expect(label).toContain(someone!.name);
    expect(label).toContain(leak!.label);
    expect(label).not.toContain('act:');
    expect(label).not.toContain('ui.flags');
  });

  it('title-cases a person the view does not list', () => {
    expect(flagLabel(v, 'warned:act:liesel_tolvane')).toContain('Liesel Tolvane');
  });

  it('a bare flag is just its kind', () => {
    expect(flagLabel(v, 'court_struck')).not.toContain(':');
  });
});
