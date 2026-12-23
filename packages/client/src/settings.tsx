/**
 * Settings (section 18 accessibility): interface and text size (100 to 200%), high contrast,
 * reduced motion, party patterns, the CRT overlay, and the keys. These are viewer preferences, not saves; they are part of the
 * profile record (storage.ts).
 */
import { createContext } from 'preact';
import { useContext, useEffect, useLayoutEffect, useState } from 'preact/hooks';
import {
  ACTIONS,
  DEFAULT_KEYS,
  keyLabel,
  keyOf,
  readKeys,
  refuseKey,
  type Action,
  type Keymap,
} from './keys';
import { t } from './session';
import { BUSES, DEFAULT_VOLUMES, type Bus, type Volumes } from './audio/bus';
import { player } from './audio/player';
import { BUILD_ID } from './build-id';
import { pushLayer, useDialog } from './dialog';
import { device, type Device } from './storage';

export interface Settings {
  /** Version 2 (D-146) added `text`, `colorblind` and `keys`; a version 1 record has no `v`. */
  v: 2;
  scale: number;
  /** Text size in percent, on top of `scale`. */
  text: number;
  contrast: boolean;
  calm: boolean;
  crt: boolean;
  /** Skip quiet phases on End Phase (D-109). On by default. */
  skipQuiet: boolean;
  /** Parties have patterns as well as colours. */
  colorblind: boolean;
  /** Tables in place of the drawings (textview.tsx). */
  asText: boolean;
  keys: Keymap;
  /** Sound (D-150): each bus in percent. */
  volume: Volumes;
  muteOnBlur: boolean;
  captions: boolean;
}

type Flag =
  | 'contrast'
  | 'calm'
  | 'crt'
  | 'skipQuiet'
  | 'colorblind'
  | 'asText'
  | 'muteOnBlur'
  | 'captions';

export const SCALE_MIN = 100;
export const SCALE_MAX = 200;
const SCALE_STEP = 10;

function systemCalm(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Stored volumes, each one checked. */
function readVolumes(raw: unknown): Volumes {
  const kept = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<Bus, unknown>>;
  const out = { ...DEFAULT_VOLUMES };
  for (const bus of BUSES) {
    const v = kept[bus];
    if (typeof v === 'number' && Number.isFinite(v)) out[bus] = Math.min(100, Math.max(0, v));
  }
  return out;
}

/** The stored settings; anything missing, unreadable or out of range takes its default. */
export function loadSettings(dev: Device = device()): Settings {
  const base: Settings = {
    v: 2,
    scale: SCALE_MIN,
    text: SCALE_MIN,
    contrast: false,
    calm: systemCalm(),
    crt: false,
    skipQuiet: true,
    colorblind: false,
    asText: false,
    keys: { ...DEFAULT_KEYS },
    volume: { ...DEFAULT_VOLUMES },
    muteOnBlur: true,
    captions: false,
  };
  const raw = dev.profile.settings;
  const kept = (raw && typeof raw === 'object' ? raw : {}) as Partial<
    Record<keyof Settings, unknown>
  >;
  const flag = (k: Flag): boolean => {
    const v = kept[k];
    return typeof v === 'boolean' ? v : base[k];
  };
  const size = (k: 'scale' | 'text'): number => {
    const v = kept[k];
    return typeof v === 'number' && Number.isFinite(v)
      ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, v))
      : base[k];
  };
  return {
    v: 2,
    scale: size('scale'),
    text: size('text'),
    contrast: flag('contrast'),
    calm: flag('calm'),
    crt: flag('crt'),
    skipQuiet: flag('skipQuiet'),
    colorblind: flag('colorblind'),
    asText: flag('asText'),
    keys: readKeys(kept.keys),
    volume: readVolumes(kept.volume),
    muteOnBlur: flag('muteOnBlur'),
    captions: flag('captions'),
  };
}

export function saveSettings(s: Settings, dev: Device = device()): Promise<void> {
  dev.profile = { ...dev.profile, settings: s };
  return dev.saveProfile();
}

/** The settings in use, for whatever shows a key. */
export const SettingsCtx = createContext<Settings | null>(null);
export const useKeys = (): Keymap => useContext(SettingsCtx)?.keys ?? DEFAULT_KEYS;

export const useAsText = (): boolean => useContext(SettingsCtx)?.asText ?? false;

/** The two sizes together stop here: past it a window holds a few words a line. */
const SIZES_MAX = 3;
/** The header, gauges and dock are magnified by the text size, but leave room for the game. */
const BAR_MAX = 1.4;
/** The least room the game's layout needs, in its own pixels (`pnpm test:pseudo` checks it). */
const ROOM = { width: 960, height: 540 };

export interface Factors {
  zoom: number;
  text: number;
  /** Magnification of the fixed bars, on top of `zoom`. */
  bar: number;
}

/**
 * What the two sizes come to in this window. A small window gives less than was asked for, so no
 * button is ever pushed off its edge.
 */
export function sizeFactors(
  s: Pick<Settings, 'scale' | 'text'>,
  window: { width: number; height: number },
): Factors {
  const room = Math.max(1, Math.min(window.width / ROOM.width, window.height / ROOM.height));
  const zoom = Math.min(s.scale / 100, room);
  const text = Math.min(s.text / 100, SIZES_MAX / zoom);
  return { zoom, text, bar: Math.max(1, Math.min(text, BAR_MAX, room / zoom)) };
}

/** The window (or the other size) gives less than the player asked for. */
const isCapped = (s: Settings): boolean => {
  const { zoom, text } = sizeFactors(s, windowSize());
  return zoom < s.scale / 100 || text < s.text / 100;
};

const windowSize = (): { width: number; height: number } => ({
  width: window.innerWidth,
  height: window.innerHeight,
});

export function useSettings(): [Settings, (s: Settings) => void] {
  const [s, set] = useState<Settings>(() => loadSettings());
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('crt', s.crt);
    root.classList.toggle('contrast', s.contrast);
    root.classList.toggle('calm', s.calm);
    root.classList.toggle('colorblind', s.colorblind);
    player.configure(s);
    const fit = (): void => {
      const { zoom, text, bar } = sizeFactors(s, windowSize());
      root.style.setProperty('zoom', String(zoom));
      root.style.setProperty('--text', String(text));
      root.style.setProperty('--bar', String(bar));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [s]);
  return [
    s,
    (next: Settings) => {
      void saveSettings(next);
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

function Size({
  label,
  value,
  min = SCALE_MIN,
  max = SCALE_MAX,
  step = SCALE_STEP,
  onChange,
  onDone,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  /** The slider was let go. */
  onDone?: () => void;
}) {
  return (
    <label class="setting">
      <span>
        {label} <strong class="mono">{value}%</strong>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={onDone}
        onInput={(e) => onChange(Number((e.target as HTMLInputElement).value))}
      />
    </label>
  );
}

/** Keys that only change another one. */
const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'];

/** One row for each action: press the button, then the key it should have. */
function Controls({ keys, onChange }: { keys: Keymap; onChange: (keys: Keymap) => void }) {
  const [waiting, setWaiting] = useState<Action | null>(null);
  const [note, setNote] = useState('');
  const name = (a: Action): string => t(`ui.controls.${a}`);
  // Before the next key can arrive, not after the next paint.
  useLayoutEffect(() => {
    if (!waiting) return;
    const take = (e: KeyboardEvent): void => {
      setWaiting(null);
      if (e.key === 'Escape') return setNote('');
      const no = refuseKey(e, waiting, keys);
      if (no?.why === 'reserved') return setNote(t('ui.controls.reserved'));
      const key = keyOf(e);
      if (no)
        return setNote(
          t('ui.controls.taken').replace('{key}', keyLabel(key)).replace('{action}', name(no.by)),
        );
      setNote(
        t('ui.controls.set').replace('{key}', keyLabel(key)).replace('{action}', name(waiting)),
      );
      onChange({ ...keys, [waiting]: key });
    };
    return pushLayer({
      gameKeys: false,
      onKey: (e) => {
        if (!MODIFIERS.includes(e.key)) take(e);
        return true;
      },
    });
  }, [waiting, keys]);
  return (
    <>
      <p class="note">{t('ui.controls.hint')}</p>
      {ACTIONS.map((a) => (
        <div class="setting" key={a}>
          <span>{name(a)}</span>
          <button
            class={`key-btn${waiting === a ? ' waiting' : ''}`}
            aria-label={`${name(a)}: ${keyLabel(keys[a])}`}
            onClick={() => {
              setNote('');
              setWaiting(a);
            }}
            onBlur={() => setWaiting((w) => (w === a ? null : w))}
          >
            {waiting === a ? t('ui.controls.press') : <kbd>{keyLabel(keys[a])}</kbd>}
          </button>
        </div>
      ))}
      <div class="setting">
        <span>{t('ui.controls.fixed')}</span>
        <span>
          <kbd>{t('ui.key.esc')}</kbd> <kbd>{t('ui.key.enter')}</kbd>
        </span>
      </div>
      <p class="note" role="status">
        {note}
      </p>
      <button
        onClick={() => {
          onChange({ ...DEFAULT_KEYS });
          setNote(t('ui.controls.restored'));
        }}
      >
        {t('ui.controls.reset')}
      </button>
    </>
  );
}

/** The buses, two switches, and a sample of each bus as its slider is let go. */
function Sound({ s, onChange }: { s: Settings; onChange: (s: Settings) => void }) {
  const sample: Partial<Record<Bus, () => void>> = {
    sfx: () => player.cues([{ id: 'stamp', level: 1 }]),
    ui: () => player.click(),
  };
  return (
    <>
      {BUSES.map((bus) => (
        <Size
          key={bus}
          label={t(`ui.sound.${bus}`)}
          value={s.volume[bus]}
          min={0}
          max={100}
          step={5}
          onChange={(v) => onChange({ ...s, volume: { ...s.volume, [bus]: v } })}
          onDone={() => sample[bus]?.()}
        />
      ))}
      <Toggle
        label={t('ui.sound.muteOnBlur')}
        on={s.muteOnBlur}
        onChange={(muteOnBlur) => onChange({ ...s, muteOnBlur })}
      />
      <Toggle
        label={t('ui.sound.captions')}
        on={s.captions}
        onChange={(captions) => onChange({ ...s, captions })}
      />
    </>
  );
}

const TABS = ['display', 'sound', 'controls'] as const;

export function SettingsDialog({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('display');
  const ref = useDialog<HTMLDivElement>({ onClose });
  const toggle = (k: Flag, label: string) => (
    <Toggle
      label={t(label)}
      on={settings[k]}
      onChange={(on) => onChange({ ...settings, [k]: on })}
    />
  );
  return (
    <div
      ref={ref}
      class="overlay menu-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={onClose}
    >
      <div class="overlay-card" onClick={(e) => e.stopPropagation()}>
        <h2 id="settings-title">{t('ui.settings')}</h2>
        <div class="room-tabs settings-tabs" role="tablist">
          {TABS.map((x) => (
            <button key={x} role="tab" aria-selected={x === tab} onClick={() => setTab(x)}>
              {t(`ui.settings.tab.${x}`)}
            </button>
          ))}
        </div>
        {tab === 'display' ? (
          <>
            <Size
              label={t('ui.settings.scale')}
              value={settings.scale}
              onChange={(scale) => onChange({ ...settings, scale })}
            />
            <Size
              label={t('ui.settings.text')}
              value={settings.text}
              onChange={(text) => onChange({ ...settings, text })}
            />
            {isCapped(settings) && <p class="note">{t('ui.settings.capped')}</p>}
            {toggle('contrast', 'ui.settings.contrast')}
            {toggle('colorblind', 'ui.settings.colorblind')}
            {toggle('asText', 'ui.settings.asText')}
            {toggle('calm', 'ui.settings.calm')}
            {toggle('crt', 'ui.crt')}
            {toggle('skipQuiet', 'ui.settings.skipQuiet')}
          </>
        ) : tab === 'sound' ? (
          <Sound s={settings} onChange={onChange} />
        ) : (
          <Controls keys={settings.keys} onChange={(keys) => onChange({ ...settings, keys })} />
        )}
        <p class="build-id">{t('ui.build').replace('{id}', BUILD_ID)}</p>
        <div class="actions-row">
          <button class="primary" onClick={onClose}>
            {t('ui.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
