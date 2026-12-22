/**
 * Display settings (section 18 accessibility): UI scale (100 to 200%), high contrast, reduced
 * motion, and the CRT overlay. These are viewer preferences, not saves; they go through the
 * StorageAdapter like everything else the game keeps.
 */
import { useEffect, useState } from 'preact/hooks';
import { t } from './session';
import { webStorage, type StorageAdapter } from './storage';

export interface Settings {
  scale: number;
  contrast: boolean;
  calm: boolean;
  crt: boolean;
  /** Skip quiet phases on End Phase (D-109). On by default. */
  skipQuiet: boolean;
}

const KEY = 'mandate.settings';
const OLD_CRT_KEY = 'mandate.crt';
export const SCALE_MIN = 100;
export const SCALE_MAX = 200;
const SCALE_STEP = 10;

function systemCalm(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The stored settings; anything missing, unreadable or out of range takes its default. */
export function loadSettings(store: StorageAdapter = webStorage): Settings {
  const base: Settings = {
    scale: SCALE_MIN,
    contrast: false,
    calm: systemCalm(),
    crt: false,
    skipQuiet: true,
  };
  const raw = store.load(KEY);
  if (!raw) return { ...base, crt: store.load(OLD_CRT_KEY) === '1' };
  let kept: Partial<Record<keyof Settings, unknown>>;
  try {
    kept = (JSON.parse(raw) ?? {}) as typeof kept;
  } catch {
    return base;
  }
  const flag = (k: 'contrast' | 'calm' | 'crt' | 'skipQuiet'): boolean => {
    const v = kept[k];
    return typeof v === 'boolean' ? v : base[k];
  };
  const { scale } = kept;
  return {
    scale:
      typeof scale === 'number' && Number.isFinite(scale)
        ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, scale))
        : base.scale,
    contrast: flag('contrast'),
    calm: flag('calm'),
    crt: flag('crt'),
    skipQuiet: flag('skipQuiet'),
  };
}

export function saveSettings(s: Settings, store: StorageAdapter = webStorage): void {
  store.save(KEY, JSON.stringify(s));
}

export function useSettings(): [Settings, (s: Settings) => void] {
  const [s, set] = useState<Settings>(() => loadSettings());
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('crt', s.crt);
    root.classList.toggle('contrast', s.contrast);
    root.classList.toggle('calm', s.calm);
    root.style.setProperty('zoom', String(s.scale / 100));
  }, [s]);
  return [
    s,
    (next: Settings) => {
      saveSettings(next);
      set(next);
    },
  ];
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div class="setting">
      <span>{label}</span>
      <button
        role="switch"
        aria-checked={on}
        class={`switch${on ? ' on' : ''}`}
        onClick={() => onChange(!on)}
      >
        {on ? t('ui.on') : t('ui.off')}
      </button>
    </div>
  );
}

export function SettingsDialog({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}) {
  return (
    <div
      class="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={onClose}
    >
      <div class="overlay-card" onClick={(e) => e.stopPropagation()}>
        <h2 id="settings-title">{t('ui.settings')}</h2>
        <label class="setting">
          <span>
            {t('ui.settings.scale')} <strong class="mono">{settings.scale}%</strong>
          </span>
          <input
            type="range"
            min={SCALE_MIN}
            max={SCALE_MAX}
            step={SCALE_STEP}
            value={settings.scale}
            onInput={(e) =>
              onChange({ ...settings, scale: Number((e.target as HTMLInputElement).value) })
            }
          />
        </label>
        <Toggle
          label={t('ui.settings.contrast')}
          on={settings.contrast}
          onChange={(contrast) => onChange({ ...settings, contrast })}
        />
        <Toggle
          label={t('ui.settings.calm')}
          on={settings.calm}
          onChange={(calm) => onChange({ ...settings, calm })}
        />
        <Toggle
          label={t('ui.crt')}
          on={settings.crt}
          onChange={(crt) => onChange({ ...settings, crt })}
        />
        <Toggle
          label={t('ui.settings.skipQuiet')}
          on={settings.skipQuiet}
          onChange={(skipQuiet) => onChange({ ...settings, skipQuiet })}
        />
        <h4 class="sub">{t('ui.keys')}</h4>
        <ul class="keys">
          <li>
            <kbd>{t('ui.key.space')}</kbd> / <kbd>{t('ui.key.enter')}</kbd> {t('ui.advance')}
          </li>
          <li>
            <kbd>1</kbd>–<kbd>9</kbd>, <kbd>0</kbd> {t('ui.keys.scenes')}
          </li>
          <li>
            <kbd>{t('ui.key.esc')}</kbd> {t('ui.keys.close')}
          </li>
        </ul>
        <div class="actions-row">
          <button class="primary" onClick={onClose} autoFocus>
            {t('ui.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
