/**
 * The game's sound (D-150): starts on the first click or key (browsers allow it no sooner),
 * writes the music a bar ahead, and makes nothing at all for a bus that is turned down to 0.
 */
import { buildDesk, DEFAULT_VOLUMES, gainOf, isSilent, type Desk, type Volumes } from './bus';
import type { Cue } from './cues';
import { SILENCE, type Mix } from './mix';
import { BAR, EFFECTS, playBar, tick } from './synth';

export interface SoundSettings {
  volume: Volumes;
  /** Quiet while the window is not in front. */
  muteOnBlur: boolean;
}

/** Write a bar when less than this is left of the last, in seconds. */
const AHEAD = 0.6;
const TICK_MS = 200;
/** How long a layer takes to come and go, and a volume to follow its slider. */
const FADE = { layer: 2.5, volume: 0.05, blur: 0.25 };
/** Between two effects of one moment. */
const GAP = 0.35;

export class Player {
  private ctx: AudioContext | null = null;
  private desk: Desk | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextBar = 0;
  private bar = 0;
  private mix: Mix = { ...SILENCE };
  private away = false;
  private settings: SoundSettings = { volume: { ...DEFAULT_VOLUMES }, muteOnBlur: true };

  constructor(private readonly make: () => AudioContext = () => new AudioContext()) {}

  /** Wait for the player's first touch, then sound can start. */
  arm(): void {
    const start = (): void => {
      window.removeEventListener('pointerdown', start, true);
      window.removeEventListener('keydown', start, true);
      this.start();
    };
    window.addEventListener('pointerdown', start, true);
    window.addEventListener('keydown', start, true);
    window.addEventListener('blur', () => this.setAway(true));
    window.addEventListener('focus', () => this.setAway(false));
  }

  start(): void {
    if (this.ctx) return;
    try {
      this.ctx = this.make();
    } catch {
      return; // no sound device: the game is whole without it
    }
    this.desk = buildDesk(this.ctx, this.settings.volume);
    this.refresh();
  }

  configure(s: SoundSettings): void {
    this.settings = s;
    if (this.ctx && this.desk)
      for (const bus of ['music', 'sfx', 'ui'] as const)
        this.desk[bus].gain.setTargetAtTime(
          gainOf(s.volume[bus]),
          this.ctx.currentTime,
          FADE.volume,
        );
    this.refresh();
  }

  setMix(mix: Mix): void {
    this.mix = mix;
    this.fadeLayers();
  }

  cues(cues: readonly Cue[]): void {
    const { ctx, desk } = this;
    if (!ctx || !desk || this.muted || isSilent(this.settings.volume, 'sfx')) return;
    let at = ctx.currentTime + 0.02;
    for (const c of cues) {
      const out = ctx.createGain();
      out.gain.value = c.level;
      out.connect(desk.sfx);
      const length = EFFECTS[c.id](ctx, out, at);
      setTimeout(() => out.disconnect(), (at - ctx.currentTime + length + 1) * 1000);
      at += GAP;
    }
  }

  click(): void {
    const { ctx, desk } = this;
    if (!ctx || !desk || this.muted || isSilent(this.settings.volume, 'ui')) return;
    tick(ctx, desk.ui, ctx.currentTime);
  }

  /** Is music being written right now? (For the tests, and nothing else asks.) */
  get composing(): boolean {
    return this.timer !== null;
  }

  private get muted(): boolean {
    return this.away && this.settings.muteOnBlur;
  }

  private setAway(away: boolean): void {
    this.away = away;
    this.refresh();
  }

  private fadeLayers(): void {
    const { ctx, desk } = this;
    if (!ctx || !desk) return;
    for (const [l, g] of Object.entries(desk.layers))
      g.gain.setTargetAtTime(this.mix[l as keyof Mix], ctx.currentTime, FADE.layer / 3);
  }

  /** Bring what runs in line with the settings and the window. */
  private refresh(): void {
    const { ctx, desk } = this;
    if (!ctx || !desk) return;
    const { volume } = this.settings;
    desk.master.gain.setTargetAtTime(
      this.muted ? 0 : gainOf(volume.master),
      ctx.currentTime,
      this.muted ? FADE.blur / 3 : FADE.volume,
    );
    const compose = !this.muted && !isSilent(volume, 'music');
    if (compose && this.timer === null) {
      this.nextBar = ctx.currentTime + 0.1;
      this.fadeLayers();
      this.timer = setInterval(() => this.compose(), TICK_MS);
      this.compose();
    } else if (!compose && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    // All buses down, or away: let the sound card sleep too, after the fade.
    const idle =
      this.muted || (['music', 'sfx', 'ui'] as const).every((bus) => isSilent(volume, bus));
    if (!idle) void ctx.resume().catch(() => undefined);
    else setTimeout(() => this.sleep(), FADE.blur * 1000 * 1.5);
  }

  private sleep(): void {
    const { volume } = this.settings;
    const idle =
      this.muted || (['music', 'sfx', 'ui'] as const).every((bus) => isSilent(volume, bus));
    if (idle) void this.ctx?.suspend().catch(() => undefined);
  }

  private compose(): void {
    const { ctx, desk } = this;
    if (!ctx || !desk) return;
    // After a sleep or a stalled timer: go on from now rather than catch up.
    if (this.nextBar < ctx.currentTime) this.nextBar = ctx.currentTime + 0.05;
    while (this.nextBar - ctx.currentTime < AHEAD) {
      playBar(ctx, desk.layers, this.mix, this.nextBar, this.bar);
      this.nextBar += BAR;
      this.bar += 1;
    }
  }
}

export const player = new Player();
