/**
 * The new-game screen (section 17), M9 slice 6: choose a difficulty tier before a run. Each tier
 * sets its adaptation (Naive, Observant, Ruthless, Paranoid). The tier's description says what
 * it changes in plain words, never how to win. When earlier runs left a legend, the screen says
 * the world remembers; the player may also start with a clean slate.
 */
import { useState } from 'preact/hooks';
import type { KnowledgeBase } from '@mandate/core';
import { GAME_TITLE } from '@mandate/core';
import { content, t } from './session';

export type Tier = 'Observer' | 'Statesman' | 'Realpolitik' | 'Day50';
export type Adaptation = 'Naive' | 'Observant' | 'Ruthless' | 'Paranoid';

export const TIERS: readonly Tier[] = ['Observer', 'Statesman', 'Realpolitik', 'Day50'];
/** Section 17 table: each tier's adaptation setting. */
export const ADAPTATION: Record<Tier, Adaptation> = {
  Observer: 'Naive',
  Statesman: 'Observant',
  Realpolitik: 'Ruthless',
  Day50: 'Paranoid',
};

export interface RunChoice {
  tier: Tier;
  adaptation: Adaptation;
  /** Start without the knowledge and legend of earlier runs. */
  cleanSlate: boolean;
  /** D-123: a constitution preset, or null for the nation's own. */
  constitution: string | null;
  /** D-131: the nation template, or null for the default. */
  nation: string | null;
  /** D-132: a scenario pack, or null. */
  pack: string | null;
  /** D-123: a seed to replay a world, or null for a fresh one. */
  seed: number | null;
}

/** The seed field: digits only, at most what the engine's seed range holds. */
const SEED_MAX = 2147483646;
function parseSeed(raw: string): number | null {
  const n = Number(raw.trim());
  return raw.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= SEED_MAX ? n : null;
}

export function NewGameScreen({
  knowledge,
  onStart,
  onBack,
}: {
  knowledge: KnowledgeBase | null;
  onStart: (c: RunChoice) => void;
  /** Back to the main menu (D-119). */
  onBack?: () => void;
}) {
  const [tier, setTier] = useState<Tier>('Statesman');
  const [cleanSlate, setCleanSlate] = useState(false);
  const [constitution, setConstitution] = useState('');
  const [nation, setNation] = useState(content.nations[0]?.id ?? '');
  const [pack, setPack] = useState('');
  const packDef = content.packs.find((p) => p.id === pack);
  const [seedText, setSeedText] = useState('');
  const seedBad = seedText.trim() !== '' && parseSeed(seedText) === null;
  const own = content.nations.find((n) => n.id === nation)?.constitution ?? '';
  const runs = knowledge?.runsCompleted ?? 0;
  return (
    <div class="newgame" role="main">
      <div class="newgame-card">
        <h1>{GAME_TITLE}</h1>
        <p class="lede">{t('ui.newgame.pick')}</p>
        <div class="tier-list" role="radiogroup" aria-label={t('ui.newgame.tier')}>
          {TIERS.map((x) => (
            <button
              key={x}
              role="radio"
              aria-checked={tier === x}
              class={`tier-card${tier === x ? ' on' : ''}`}
              onClick={() => setTier(x)}
            >
              <span class="tier-name">{t(`ui.newgame.tier.${x}`)}</span>
              <span class="tier-desc">{t(`ui.newgame.tier.${x}.desc`)}</span>
            </button>
          ))}
        </div>
        <div class="newgame-setup">
          <label class="field">
            <span>{t('ui.newgame.pack')}</span>
            <select
              value={pack}
              onChange={(e) => {
                const id = e.currentTarget.value;
                setPack(id);
                // A pack sets the nation and the constitution; the two selects show its choice.
                const p = content.packs.find((x) => x.id === id);
                if (p) {
                  setNation(p.nation);
                  setConstitution(p.constitution ?? '');
                }
              }}
            >
              <option value="">{t('ui.newgame.pack.none')}</option>
              {content.packs.map((p) => (
                <option key={p.id} value={p.id}>
                  {t(p.labelKey)}
                </option>
              ))}
            </select>
            {packDef && <span class="note">{t(packDef.descKey)}</span>}
            {packDef && <span class="note">{t('ui.newgame.pack.sets')}</span>}
          </label>
          <label class="field">
            <span>{t('ui.newgame.nation')}</span>
            <select
              value={nation}
              disabled={packDef !== undefined}
              onChange={(e) => {
                setNation(e.currentTarget.value);
                // The preset list leaves out the nation's own constitution, so start from it.
                setConstitution('');
              }}
            >
              {content.nations
                .filter((n) => !n.deprecated)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
            </select>
            <span class="note">{t(`nation.${nation}.blurb`)}</span>
          </label>
          <label class="field">
            <span>{t('ui.newgame.constitution')}</span>
            <select
              value={constitution}
              disabled={packDef !== undefined}
              onChange={(e) => setConstitution(e.currentTarget.value)}
            >
              <option value="">
                {t('ui.newgame.constitution.own').replace('{name}', t(`constitution.${own}`))}
              </option>
              {content.constitutions
                .filter((c) => c.id !== own)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {t(c.labelKey)}
                  </option>
                ))}
            </select>
          </label>
          <label class="field">
            <span>{t('ui.newgame.seed')}</span>
            <input
              type="number"
              min={1}
              max={SEED_MAX}
              step={1}
              value={seedText}
              placeholder={t('ui.newgame.seed.random')}
              aria-invalid={seedBad}
              onInput={(e) => setSeedText(e.currentTarget.value)}
            />
            {seedBad && <span class="note warn">{t('ui.newgame.seed.bad')}</span>}
          </label>
        </div>
        {runs > 0 && (
          <div class="legend-note">
            <p>{t('ui.newgame.legend').replace('{n}', String(runs))}</p>
            <label class="check">
              <input
                type="checkbox"
                checked={cleanSlate}
                onChange={(e) => setCleanSlate((e.target as HTMLInputElement).checked)}
              />{' '}
              {t('ui.newgame.cleanSlate')}
            </label>
          </div>
        )}
        <div class="newgame-foot">
          {onBack && <button onClick={onBack}>{t('ui.newgame.back')}</button>}
          <button
            class="primary newgame-start"
            disabled={seedBad}
            onClick={() =>
              onStart({
                tier,
                adaptation: ADAPTATION[tier],
                cleanSlate,
                constitution: constitution || null,
                nation: nation || null,
                pack: pack || null,
                seed: parseSeed(seedText),
              })
            }
            autoFocus
          >
            {t('ui.newgame.start')}
          </button>
        </div>
      </div>
    </div>
  );
}
