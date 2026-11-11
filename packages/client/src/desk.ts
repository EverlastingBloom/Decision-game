/**
 * Leader's Desk placeholder scene (section 18): flat-color shapes on a 480x270 canvas,
 * integer-scaled with nearest-neighbor. Final art replaces this via the asset manifest.
 */
import { Application, Container, Graphics, Text } from 'pixi.js';

export const INTERNAL_W = 480;
export const INTERNAL_H = 270;

/** Placeholder palette subset (warm ambers for the desk, section 18). */
const PAL = {
  wall: 0x2a2233,
  window: 0x3b4a6b,
  desk: 0x6b4a2e,
  deskEdge: 0x4a321f,
  paper: 0xe8dcc0,
  red: 0x9c2f2f,
  phone: 0x1f1f24,
  folder: 0xc89b3c,
  label: 0xf2e6c8,
};

interface Hotspot {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: number;
}

const HOTSPOTS: Hotspot[] = [
  { label: 'phone', x: 40, y: 170, w: 48, h: 28, color: PAL.phone },
  { label: 'dossiers', x: 110, y: 176, w: 64, h: 40, color: PAL.folder },
  { label: 'newspaper', x: 196, y: 172, w: 72, h: 46, color: PAL.paper },
  { label: 'red folder', x: 290, y: 178, w: 60, h: 38, color: PAL.red },
  { label: 'ledger', x: 372, y: 176, w: 64, h: 40, color: PAL.deskEdge },
];

/** Largest integer scale that fits the container (letterboxed). */
export function integerScale(containerW: number, containerH: number): number {
  return Math.max(1, Math.floor(Math.min(containerW / INTERNAL_W, containerH / INTERNAL_H)));
}

export async function mountDesk(
  host: HTMLElement,
  reduceMotion: boolean,
): Promise<{ setPhase(label: string): void; destroy(): void }> {
  const app = new Application();
  await app.init({
    width: INTERNAL_W,
    height: INTERNAL_H,
    background: PAL.wall,
    antialias: false,
    resolution: 1,
  });
  const canvas = app.canvas;
  canvas.style.imageRendering = 'pixelated';
  canvas.setAttribute('aria-label', "Leader's desk");
  host.appendChild(canvas);
  const fit = (): void => {
    const s = integerScale(host.clientWidth || INTERNAL_W, Math.max(host.clientHeight, INTERNAL_H));
    canvas.style.width = `${INTERNAL_W * s}px`;
    canvas.style.height = `${INTERNAL_H * s}px`;
  };
  fit();
  window.addEventListener('resize', fit);

  const scene = new Container();
  app.stage.addChild(scene);
  scene.addChild(new Graphics().rect(300, 24, 150, 90).fill(PAL.window));
  scene.addChild(new Graphics().rect(0, 150, INTERNAL_W, 120).fill(PAL.desk));
  scene.addChild(new Graphics().rect(0, 150, INTERNAL_W, 4).fill(PAL.deskEdge));
  const style = { fontFamily: 'monospace', fontSize: 8, fill: PAL.label };
  for (const h of HOTSPOTS) {
    scene.addChild(new Graphics().rect(h.x, h.y, h.w, h.h).fill(h.color));
    const label = new Text({ text: h.label, style });
    label.position.set(h.x, h.y + h.h + 3);
    scene.addChild(label);
  }
  const phaseText = new Text({ text: '', style: { ...style, fontSize: 16 } });
  phaseText.position.set(16, 16);
  scene.addChild(phaseText);

  // Ambient crowd outside the window: drifting dots, disabled by reduceMotion.
  const crowd = new Graphics();
  scene.addChild(crowd);
  let frame = 0;
  if (!reduceMotion) {
    app.ticker.add(() => {
      frame++;
      crowd.clear();
      for (let i = 0; i < 12; i++)
        crowd
          .rect(304 + ((i * 13 + Math.floor(frame / 8)) % 140), 100 + (i % 3) * 4, 2, 3)
          .fill(0x1a1a22);
    });
  }

  return {
    setPhase(label: string) {
      phaseText.text = label;
    },
    destroy() {
      window.removeEventListener('resize', fit);
      app.destroy(true);
    },
  };
}
