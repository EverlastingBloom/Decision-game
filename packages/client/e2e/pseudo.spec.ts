/**
 * The pseudo-locale scan (M11 slice 3, D-126). In the pseudo build every string is accented,
 * bracketed and 35% longer than English. This walks every room and tab of a fresh run, at 100%
 * and 200% interface size, and fails on any text that is cut off: clipped by a box that hides
 * overflow, spilling out of its own box, or off the edge of the window.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { pseudoLocalize } from '../src/pseudo';
import { presetSettings } from './profile';

const bundle = JSON.parse(
  readFileSync(new URL('../../content/dist/bundle.json', import.meta.url), 'utf8'),
) as {
  strings: Record<string, Record<string, string>>;
  names: { given: string[]; family: string[]; regions: string[] };
  nations: {
    name: string;
    neighbors: { name: string }[];
    parties: { pool: { name: string; short: string }[] };
  }[];
};
/** The only words that need no translation: names, and the game's own. */
const NAMES = new Set(
  [
    'Mandate',
    ...Object.values(bundle.names).flat(),
    ...bundle.nations.flatMap((n) => [
      n.name,
      ...n.neighbors.map((x) => x.name),
      ...n.parties.pool.flatMap((x) => [x.name, x.short]),
    ]),
  ].flatMap((name) => name.split(' ')),
);
const isName = (text: string): boolean =>
  text.split(/[\s,·/()]+/).every((w) => !/[A-Za-z]{3,}/.test(w) || NAMES.has(w));
/** The on-screen label for a string key in the pseudo build. */
const L = (key: string): string => pseudoLocalize(bundle.strings['en']?.[key] ?? key);

/** Rooms in dock order (hotkeys 1 to 6) with their tabs; must follow ROOMS in main.tsx. */
const ROOMS: { key: string; scenes: string[] }[] = [
  { key: '1', scenes: ['desk'] },
  { key: '2', scenes: ['briefing', 'press', 'intel'] },
  { key: '3', scenes: ['cabinet'] },
  { key: '4', scenes: ['parliament', 'negotiation', 'laws'] },
  { key: '5', scenes: ['notebook', 'actions'] },
  { key: '6', scenes: ['warroom', 'military', 'situation'] },
];

interface Clip {
  text: string;
  why: string;
  where: string;
}

/**
 * Runs in the page: every visible text node that is cut off, and why; and (for the report) every
 * visible text with no pseudo brackets, which is text that did not come through `t()`.
 */
function scan(): { cut: { text: string; why: string }[]; plain: string[] } {
  const cut: { text: string; why: string }[] = [];
  const plain: string[] = [];
  const page = document.documentElement.getBoundingClientRect();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const spilled = new Set<Element>();
  const tag = (a: Element) => `<${a.tagName.toLowerCase()} class="${String(a.className)}">`;
  // An ellipsis is fine when the full text is a hover away (a title on the line or around it).
  const titled = (a: Element, text: string) =>
    (a.closest('[title]')?.getAttribute('title') ?? '').includes(text);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? '').trim();
    const el = n.parentElement;
    // For screen readers only: it has no size on purpose.
    if (el?.closest('.sr-only')) continue;
    if (!text || !el || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const rs = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    if (rs.length === 0) continue;
    if (!text.includes('[') && /[A-Za-z]{3,}/.test(text)) plain.push(text);
    const box = {
      l: Math.min(...rs.map((r) => r.left)),
      r: Math.max(...rs.map((r) => r.right)),
      t: Math.min(...rs.map((r) => r.top)),
      b: Math.max(...rs.map((r) => r.bottom)),
    };
    const short = text.slice(0, 60);
    const cs = getComputedStyle(el);
    // Spilling sideways out of its own box (overflow visible: it runs over its neighbours). SVG
    // text has no box of its own; it is checked against the clipping boxes below.
    const own = el.getBoundingClientRect();
    if (
      !(el instanceof SVGElement) &&
      !spilled.has(el) &&
      cs.display !== 'inline' &&
      cs.overflowX === 'visible' &&
      own.width > 0 &&
      (box.l < own.left - 1 || box.r > own.right + 1)
    ) {
      spilled.add(el);
      const over = Math.round(Math.max(own.left - box.l, box.r - own.right));
      cut.push({ text: short, why: `spills its box by ${over}px` });
      continue;
    }
    let reachable = false; // in a scroller, or hidden on purpose: off-screen is fine
    let why = '';
    for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      const ar = a.getBoundingClientRect();
      const horiz = box.l < ar.left - 1 || box.r > ar.right + 1;
      const vert = box.t < ar.top - 1 || box.b > ar.bottom + 1;
      const clipX = s.overflowX === 'hidden' || s.overflowX === 'clip';
      const clipY = s.overflowY === 'hidden' || s.overflowY === 'clip';
      const scrollX = s.overflowX === 'auto' || s.overflowX === 'scroll';
      const scrollY = s.overflowY === 'auto' || s.overflowY === 'scroll';
      if (scrollX || scrollY) {
        // A scroller makes the text reachable along its scrolling axes; a cut on the other counts.
        if ((clipX && horiz) || (clipY && vert)) why = `cut by the scroller ${tag(a)}`;
        reachable = true;
        break;
      }
      // Wholly outside a clipping box is a panel slid away on purpose: not on screen at all.
      const outside =
        box.r <= ar.left || box.l >= ar.right || box.b <= ar.top || box.t >= ar.bottom;
      if ((clipX || clipY) && outside) {
        reachable = true;
        break;
      }
      if (clipX && horiz && s.textOverflow === 'ellipsis' && !vert && titled(a, text)) break;
      // So is a line clamp (the last line ends in an ellipsis) with the full text a hover away.
      const clamp = s.getPropertyValue('-webkit-line-clamp');
      if (clipY && vert && clamp !== '' && clamp !== 'none' && titled(a, text)) break;
      if ((clipX && horiz) || (clipY && vert)) {
        why = `clipped by ${tag(a)}`;
        break;
      }
    }
    if (why) cut.push({ text: short, why });
    else if (!reachable && (box.r > page.right + 1 || box.b > page.bottom + 1))
      cut.push({ text: short, why: 'off the edge of the window' });
  }
  return { cut, plain };
}

/** Text that bypassed `t()`, by screen, for the report (PSEUDO_PLAIN=<file>). */
const plain = new Map<string, Set<string>>();

async function scanInto(page: Page, where: string, all: Clip[]): Promise<void> {
  await page.waitForTimeout(150);
  const r = await page.evaluate(scan);
  for (const c of r.cut) all.push({ ...c, where });
  for (const p of r.plain) (plain.get(p) ?? plain.set(p, new Set()).get(p))?.add(where);
}

/** Interface size, text size, and the window: the usual one, and the smallest the shell allows. */
const HD = { width: 1920, height: 1080 };
const SMALLEST = { width: 960, height: 600 };
for (const [scale, text, viewport, asText] of [
  [100, 100, HD],
  [200, 100, HD],
  [100, 200, HD],
  [200, 200, HD],
  [200, 200, SMALLEST],
  [100, 200, HD, true],
] as const) {
  test(`no text is cut off in the pseudo-locale at ${scale}% interface size, ${text}% text, ${viewport.width} px wide${asText ? ', drawings as text' : ''}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await presetSettings(page, {
      scale,
      text,
      asText: asText ?? false,
      calm: true,
      skipQuiet: false,
    });
    await page.goto('/');
    const all: Clip[] = [];

    // The main menu and the prologue (D-119) are optional, so the scan runs on builds without them.
    const begin = page.getByRole('button', { name: L('ui.newgame.start') });
    const menuNew = page.getByRole('button', { name: L('ui.menu.new') });
    await expect(begin.or(menuNew)).toBeVisible();
    if (await menuNew.isVisible()) {
      await scanInto(page, 'menu', all);
      await page.getByRole('button', { name: L('ui.settings') }).click();
      for (const tab of ['display', 'sound', 'controls']) {
        await page.getByRole('tab', { name: L(`ui.settings.tab.${tab}`) }).click();
        await scanInto(page, `settings / ${tab}`, all);
      }
      await page.keyboard.press('Escape');
      await menuNew.click();
    }
    await scanInto(page, 'new game', all);
    // A fixed world, so a failure reproduces (PSEUDO_SEED to try others).
    await page.getByRole('spinbutton').fill(process.env['PSEUDO_SEED'] ?? '7');
    await begin.click();
    const skip = page.getByRole('button', { name: L('ui.prologue.skip') });
    const dock = page.getByRole('navigation', { name: L('ui.desk.where') });
    await expect(skip.or(dock)).toBeVisible();
    if (await skip.isVisible()) {
      await scanInto(page, 'prologue', all);
      await skip.click();
    }
    await expect(dock).toBeVisible();
    // Builds without the prologue open on a first-run guide, a dialog that holds the room keys.
    const guide = page.getByRole('dialog');
    if (await guide.isVisible()) {
      await scanInto(page, 'guide', all);
      await guide.getByRole('button').first().click();
      await expect(guide).toBeHidden();
    }
    await scanInto(page, 'desk', all);
    // The action wheel on a party, one category open, then the party's file.
    const party = page.locator(asText ? '.map-text button.link' : '.tok-party').first();
    if (!asText) {
      await party.click();
      await page.locator('.wheel-sector').first().hover();
      await scanInto(page, 'wheel', all);
      await page.keyboard.press('Escape');
    }
    await party.press('Enter');
    await scanInto(page, 'file', all);
    await page.keyboard.press('Escape');

    // Twice round the rooms: at the first Briefing, and two cycles in once the run has a past.
    for (const pass of ['start', 'cycle 3']) {
      if (pass !== 'start') {
        await page.keyboard.press('1');
        for (let i = 0; i < 10; i++) await page.keyboard.press('Space');
      }
      for (const room of ROOMS) {
        // A room key closes the room it names when that room is already open, so start from the
        // desk (1 never toggles): the run may open in the Country room.
        await page.keyboard.press('1');
        await page.keyboard.press(room.key);
        for (const [i, scene] of room.scenes.entries()) {
          if (i > 0) await page.getByRole('tab', { name: L(`ui.scene.${scene}`) }).click();
          await scanInto(page, `${pass} / ${scene}`, all);
          if (scene === 'laws') {
            // A bill template open on the draft screen (D-128): its clauses, sliders, and sunset.
            const from = page.getByRole('combobox', { name: L('ui.law.startFrom') });
            await from.selectOption({ index: 1 });
            await scanInto(page, `${pass} / laws (template)`, all);
            await from.selectOption({ index: 0 });
          }
        }
        await page.keyboard.press(room.key); // back to the desk
      }
    }

    // The end of a run: resign, and read the Post-Mortem.
    await page.keyboard.press('6');
    await page.getByRole('tab', { name: L('ui.scene.situation') }).click();
    await page.locator('.resign button').first().click();
    await page.locator('.confirm-bar .primary').click();
    await expect(page.locator('.pm-section').first()).toBeVisible();
    await scanInto(page, 'post-mortem', all);

    const seen = new Set<string>();
    const report = all.filter((c) => {
      const k = c.text + c.why;
      return seen.has(k) ? false : (seen.add(k), true);
    });
    const out = process.env['PSEUDO_PLAIN'];
    if (out) {
      const rows = [...plain].map(([text, at]) => `${text}\t${[...at][0] ?? ''}`).sort();
      writeFileSync(`${out}.${scale}-${text}-${viewport.width}.tsv`, rows.join('\n'));
      const missing = await page.evaluate(() =>
        [...((globalThis as { __missingStrings?: Set<string> }).__missingStrings ?? [])].sort(),
      );
      writeFileSync(`${out}.${scale}-${text}-${viewport.width}.missing.txt`, missing.join('\n'));
    }
    expect(errors, 'page errors').toEqual([]);
    // Text that did not come through `t()` must be a name (D-147).
    const loose = [...plain].filter(([text]) => !isName(text));
    expect(loose.map(([text, at]) => `${[...at][0] ?? ''}: "${text}"`)).toEqual([]);
    const missing = await page.evaluate(() => [
      ...((globalThis as { __missingStrings?: Set<string> }).__missingStrings ?? []),
    ]);
    expect(missing.sort(), 'keys without a sentence').toEqual([]);
    expect(report.map((c) => `${c.where}: "${c.text}" ${c.why}`)).toEqual([]);
  });
}
