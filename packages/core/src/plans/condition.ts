/**
 * Condition language (section 6). A small typed expression language over state and events,
 * parsed once into an AST (no eval). Grammar:
 *
 *   expr    := or
 *   or      := and (('or' | '||') and)*
 *   and     := not (('and' | '&&') not)*
 *   not     := ('not' | '!') not | primary
 *   primary := '(' expr ')' | 'true' | 'false' | path [op literal | 'in' '[' literal, ... ']']
 *   op      := '<' | '<=' | '>' | '>=' | '==' | '!='
 *
 * Paths: `econ.inflation`, `society.approval`, `derived.cri`, `player.attention`,
 * `actor.<id>.status`, `party.<id|short>.seats`, `faction.<id>.tension`, `bill.<id>.status`,
 * `flag:<key>` (strength, 0 when absent), `vote.failed`, `vote.passed`, `event.<Kind>` (count
 * this cycle), `step.<id>.outcome`, `rumor.<topic>` (count), `tick`, `phase`.
 * A bare path is true when its value is truthy (non-zero number, non-empty string, true).
 */
import type { ActorId, OfficeId, PartyId } from '../state/ids';
import type { ActivePlan, ConditionAst, WorldState } from '../state/types';
import type { GameEvent } from '../engine/events';

export class ConditionError extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
    this.name = 'ConditionError';
  }
}

type Tok =
  | { t: 'path'; v: string; pos: number }
  | { t: 'num'; v: number; pos: number }
  | { t: 'str'; v: string; pos: number }
  | { t: 'op'; v: string; pos: number }
  | { t: 'punct'; v: '(' | ')' | '[' | ']' | ','; pos: number };

const CMP_OPS = ['<=', '>=', '==', '!=', '<', '>'] as const;
type CmpOp = (typeof CMP_OPS)[number];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i] ?? '';
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ('()[],'.includes(ch)) {
      out.push({ t: 'punct', v: ch as '(' | ')' | '[' | ']' | ',', pos: i });
      i++;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '&&' || two === '||') {
      out.push({ t: 'path', v: two === '&&' ? 'and' : 'or', pos: i });
      i += 2;
      continue;
    }
    const op = CMP_OPS.find((o) => src.startsWith(o, i));
    if (op) {
      out.push({ t: 'op', v: op, pos: i });
      i += op.length;
      continue;
    }
    if (ch === '!') {
      out.push({ t: 'path', v: 'not', pos: i });
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const end = src.indexOf(ch, i + 1);
      if (end < 0) throw new ConditionError('unterminated string', i);
      out.push({ t: 'str', v: src.slice(i + 1, end), pos: i });
      i = end + 1;
      continue;
    }
    const num = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (num && (ch === '-' || /\d/.test(ch))) {
      out.push({ t: 'num', v: Number(num[0]), pos: i });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_$][A-Za-z0-9_.:$-]*/.exec(src.slice(i));
    if (word) {
      out.push({ t: 'path', v: word[0], pos: i });
      i += word[0].length;
      continue;
    }
    throw new ConditionError(`unexpected character "${ch}"`, i);
  }
  return out;
}

/** Parse a condition string into an AST. Throws ConditionError with a position. */
/** Bound on the parse cache: sprout and scenario conditions are filled in, so texts vary. */
const PARSE_CACHE_LIMIT = 5_000;
const parsed = new Map<string, ConditionAst>();

/**
 * `parseCondition` with a bounded cache (D-111), for conditions that are parsed, evaluated and
 * dropped (tension lines, counters, situations, events, rumors, laws, scenarios, sprouts). The
 * tree is shared between callers: never mutate it or store it in the world state (plans store
 * theirs, so they keep calling `parseCondition`). Parsing is pure, so the cache cannot change
 * an outcome; a syntax error is not cached and throws every time, as before.
 */
export function parseConditionCached(src: string): ConditionAst {
  let ast = parsed.get(src);
  if (ast === undefined) {
    ast = parseCondition(src);
    if (parsed.size >= PARSE_CACHE_LIMIT) parsed.clear();
    parsed.set(src, ast);
  }
  return ast;
}

export function parseCondition(src: string): ConditionAst {
  const toks = tokenize(src);
  let k = 0;
  const peek = (): Tok | undefined => toks[k];
  const isWord = (w: string): boolean => {
    const t = peek();
    return t !== undefined && t.t === 'path' && t.v === w;
  };
  const expectPunct = (v: string): void => {
    const t = peek();
    if (!t || t.t !== 'punct' || t.v !== v)
      throw new ConditionError(`expected "${v}"`, t?.pos ?? src.length);
    k++;
  };
  const literal = (): number | string | boolean => {
    const t = peek();
    if (!t) throw new ConditionError('expected a value', src.length);
    k++;
    if (t.t === 'num' || t.t === 'str') return t.v;
    if (t.t === 'path') return t.v === 'true' ? true : t.v === 'false' ? false : t.v;
    throw new ConditionError('expected a value', t.pos);
  };
  const primary = (): ConditionAst => {
    const t = peek();
    if (!t) throw new ConditionError('unexpected end of condition', src.length);
    if (t.t === 'punct' && t.v === '(') {
      k++;
      const e = orExpr();
      expectPunct(')');
      return e;
    }
    if (t.t !== 'path') throw new ConditionError('expected a path', t.pos);
    k++;
    if (t.v === 'true') return { op: 'true' };
    if (t.v === 'false') return { op: 'false' };
    const n = peek();
    if (n && n.t === 'op') {
      k++;
      return { op: 'cmp', path: t.v, cmp: n.v as CmpOp, value: literal() };
    }
    if (n && n.t === 'path' && n.v === 'in') {
      k++;
      expectPunct('[');
      const values: (number | string | boolean)[] = [literal()];
      while (peek()?.t === 'punct' && peek()?.v === ',') {
        k++;
        values.push(literal());
      }
      expectPunct(']');
      return { op: 'in', path: t.v, values };
    }
    if (t.v.startsWith('flag:')) return { op: 'flag', key: t.v.slice(5), minStrength: 0 };
    return { op: 'truthy', path: t.v };
  };
  const notExpr = (): ConditionAst => {
    if (isWord('not')) {
      k++;
      return { op: 'not', arg: notExpr() };
    }
    return primary();
  };
  const andExpr = (): ConditionAst => {
    const args = [notExpr()];
    while (isWord('and')) {
      k++;
      args.push(notExpr());
    }
    return args.length === 1 ? (args[0] as ConditionAst) : { op: 'and', args };
  };
  const orExpr = (): ConditionAst => {
    const args = [andExpr()];
    while (isWord('or')) {
      k++;
      args.push(andExpr());
    }
    return args.length === 1 ? (args[0] as ConditionAst) : { op: 'or', args };
  };
  if (toks.length === 0) throw new ConditionError('empty condition', 0);
  const ast = orExpr();
  if (k < toks.length) throw new ConditionError('unexpected input', toks[k]?.pos ?? src.length);
  return ast;
}

export type CondValue = number | string | boolean | null;

export interface CondEnv {
  state: WorldState;
  /** Events seen so far this cycle (for `event.*` and `vote.*`). */
  events: readonly GameEvent[];
  plan: ActivePlan | null;
}

function walk(obj: unknown, parts: readonly string[]): CondValue {
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur === null || typeof cur !== 'object') return null;
    cur = (cur as Record<string, unknown>)[p];
  }
  if (typeof cur === 'number' || typeof cur === 'string' || typeof cur === 'boolean') return cur;
  return null;
}

function findId<T>(
  rec: Record<string, T>,
  prefix: string,
  id: string,
  alt?: (x: T) => string,
): T | undefined {
  return (
    rec[id] ??
    rec[`${prefix}:${id}`] ??
    (alt ? Object.values(rec).find((x) => alt(x).toLowerCase() === id.toLowerCase()) : undefined)
  );
}

/** The escalation ladder's ranks (M10 slice 6c, for `nation.<id>.escalation`). */
const ESCALATION_RANK: Record<string, number> = {
  none: 0,
  showOfForce: 1,
  skirmish: 2,
  limitedWar: 3,
  fullWar: 4,
};

/** A path cut at its dots: `actor.x.traits.greed` has `a` = x and `rest` = traits, greed. */
interface PathParts {
  ns: string | undefined;
  a: string | undefined;
  /** Everything after the namespace, and after `a`. Shared between callers: never mutate. */
  tail: readonly string[];
  rest: readonly string[];
}
/** A pure memo of the split, bounded like the parse cache. */
const splitPaths = new Map<string, PathParts>();

function splitPath(path: string): PathParts {
  let p = splitPaths.get(path);
  if (p === undefined) {
    const parts = path.split('.');
    p = { ns: parts[0], a: parts[1], tail: parts.slice(1), rest: parts.slice(2) };
    if (splitPaths.size >= PARSE_CACHE_LIMIT) splitPaths.clear();
    splitPaths.set(path, p);
  }
  return p;
}

/** Resolve a path to a value (null when it does not exist). Pure. */
export function resolvePath(env: CondEnv, path: string): CondValue {
  const s = env.state;
  if (path.startsWith('flag:')) {
    const id = s.flags.byKey[path.slice(5)];
    return id === undefined ? 0 : (s.flags.byId[id]?.strength ?? 0);
  }
  const { ns, a, tail, rest } = splitPath(path);
  switch (ns) {
    case 'tick':
      return s.tick;
    case 'phase':
      return s.phase;
    case 'econ':
      return walk(s.nation.econ, tail);
    case 'society':
      return walk(s.nation.society, tail);
    case 'security':
      return walk(s.nation.security, tail);
    case 'derived':
      return walk(s.derived, tail);
    case 'player':
      return walk(s.player, tail);
    case 'actor': {
      const x = a === undefined ? undefined : findId(s.actors, 'act', a);
      return x ? walk(x, rest) : null;
    }
    case 'party': {
      const x = a === undefined ? undefined : findId(s.parties, 'party', a, (p) => p.short);
      return x ? walk(x, rest) : null;
    }
    case 'faction': {
      const x = a === undefined ? undefined : findId(s.factions, 'faction', a);
      if (!x) return null;
      if (rest[0] === 'tension') return s.tension[x.id]?.value ?? null;
      return walk(x, rest);
    }
    case 'bill': {
      if (a === undefined) return null;
      const named = (x: { id: string }): boolean => x.id === a || x.id === `bill:${a}`;
      const b = s.laws.pipeline.find(named) ?? s.laws.enacted.find(named);
      return b ? walk(b, rest) : null;
    }
    case 'vote': {
      const v = s.politics.lastVote;
      const now = v !== null && v.tick === s.tick;
      if (a === 'failed') return now && !v.passed;
      if (a === 'passed') return now && v.passed;
      return now ? (walk(v, [a ?? '', ...rest]) ?? walk(v.tally, [a ?? ''])) : null;
    }
    case 'event':
      return a === undefined ? null : env.events.filter((e) => e.kind === a).length;
    case 'step': {
      const st = env.plan?.steps.find((x) => x.id === a);
      if (!st) return null;
      if (rest[0] === 'done') return st.status === 'done' || st.status === 'failed';
      return walk(st, rest.length > 0 ? rest : ['status']);
    }
    case 'rumor':
      return a === undefined ? null : s.info.rumors.filter((r) => r.claim.topic === a).length;
    case 'scenario': {
      // M6: scenario.<def>.state (current state, or '') and scenario.<def>.active.
      const inst = s.butterfly.scenarios.find((x) => x.def === a && x.outcome === null);
      if (rest[0] === 'active') return inst !== undefined;
      if (rest[0] === 'state') return inst?.state ?? '';
      return null;
    }
    case 'region': {
      // M10 slice 6c: region.<id>.<field> (separatism, unrest, population, governorAmbition).
      const r = a === undefined ? undefined : findId(s.nation.society.regions, 'region', a);
      return r ? walk(r, rest) : null;
    }
    case 'nation': {
      // M10 slice 6c: nation.<id>.border (border tension), .escalation (the ladder's rank,
      // 0 none .. 4 full war), .tension / .trust (toward you), .hostility (what they believe of
      // you), or the nation's own fields.
      const n = a === undefined ? undefined : findId(s.world.nations, 'nation', a);
      if (!n) return null;
      const f = rest[0];
      if (f === 'border') return s.nation.security.borderTension[n.id] ?? 0;
      if (f === 'escalation')
        return ESCALATION_RANK[s.nation.security.escalation[n.id] ?? 'none'] ?? 0;
      if (f === 'tension' || f === 'trust') return n.relationToPlayer[f];
      if (f === 'hostility') return n.beliefs.hostility;
      return walk(n, rest);
    }
    case 'outlet': {
      // M10 slice 6c: outlet.<id>.<field> (independence, credibility, circulation: 0..1).
      const o = a === undefined ? undefined : findId(s.info.outlets, 'outlet', a);
      return o ? walk(o, rest) : null;
    }
    case 'courts':
      // M10 slice 6c: courts.independence, courts.packed, courts.judicialReview.
      return walk(s.institutions.courts, tail);
    case 'coup': {
      // M10: coup.rebelShare, coup.evidence, coup.detected (the coup's code-hook record).
      const c = s.nation.military.coup;
      if (a === 'detected') return c !== null && c.detectedTick !== null;
      if (a === 'rebelShare') return c?.rebelShare ?? 0;
      if (a === 'evidence') return c?.evidence ?? 0;
      return null;
    }
    case 'uprising': {
      // M10 slice 3b: uprising.mobilization, .eliteSplit, .paralysis, .index, .tipped.
      const u = s.politics.uprising;
      const live = u !== null && u.result === null;
      if (a === 'tipped') return live && u.ripe;
      if (a === 'mobilization' || a === 'eliteSplit' || a === 'paralysis' || a === 'index')
        return live ? u[a] : 0;
      return null;
    }
    case 'spill': {
      // M10 slice 3b: spill.pledgesFor and spill.pledgesAgainst, as shares of the caucus.
      const p = s.politics.spill;
      if (!p || p.result !== null || p.caucus <= 0) return 0;
      const side = a === 'pledgesFor' ? 'for' : a === 'pledgesAgainst' ? 'against' : null;
      if (side === null) return null;
      const n = Object.values(p.pledges).filter((v) => v === side).length;
      return n / p.caucus;
    }
    case 'caucus': {
      // M10 slice 3b: caucus.trust, the player's party members' mean trust in the player.
      if (a !== 'trust') return null;
      const own = s.actors[s.player.actorId]?.partyId ?? null;
      let n = 0;
      let sum = 0;
      for (const l of Object.values(s.legislators))
        if (own !== null && l.partyId === own) {
          n += 1;
          sum += l.trust;
        }
      return n > 0 ? sum / n : 50;
    }
    case 'coalition': {
      // M5: coalition.policy.<axis>, coalition.trust.<party>, coalition.member.<party>,
      // coalition.holder.<office> (the holder's party id, or '').
      const c = s.coalition;
      const key = rest.join('.');
      if (a === 'policy') return walk(s.coalitionSys.policy, rest);
      if (a === 'trust') return c ? (c.trust[key as PartyId] ?? null) : null;
      if (a === 'member') return c ? c.members.includes(key as PartyId) : false;
      if (a === 'holder') {
        const o =
          s.institutions.offices[(key.startsWith('office:') ? key : `office:${key}`) as OfficeId];
        const h = o?.holder ? s.actors[o.holder] : undefined;
        return h?.partyId ?? '';
      }
      if (a === 'seats') return c ? c.seats : 0;
      return null;
    }
    default:
      return null;
  }
}

function truthy(v: CondValue): boolean {
  return v !== null && v !== false && v !== 0 && v !== '';
}

function compare(l: CondValue, cmp: CmpOp, r: number | string | boolean): boolean {
  if (l === null) return false;
  if (typeof l === 'number' && typeof r === 'number') {
    switch (cmp) {
      case '<':
        return l < r;
      case '<=':
        return l <= r;
      case '>':
        return l > r;
      case '>=':
        return l >= r;
      case '==':
        return l === r;
      case '!=':
        return l !== r;
    }
  }
  if (cmp === '==') return String(l) === String(r);
  if (cmp === '!=') return String(l) !== String(r);
  return false;
}

/** Evaluate a condition. Pure. */
export function evaluate(ast: ConditionAst, env: CondEnv): boolean {
  switch (ast.op) {
    case 'true':
      return true;
    case 'false':
      return false;
    case 'and':
      return ast.args.every((x) => evaluate(x, env));
    case 'or':
      return ast.args.some((x) => evaluate(x, env));
    case 'not':
      return !evaluate(ast.arg, env);
    case 'cmp':
      return compare(resolvePath(env, ast.path), ast.cmp as CmpOp, ast.value);
    case 'in': {
      const v = resolvePath(env, ast.path);
      return v !== null && ast.values.some((x) => String(x) === String(v));
    }
    case 'flag': {
      const id = env.state.flags.byKey[ast.key];
      const st = id === undefined ? 0 : (env.state.flags.byId[id]?.strength ?? 0);
      return id !== undefined && st >= ast.minStrength;
    }
    case 'truthy':
      return truthy(resolvePath(env, ast.path));
  }
}

/** Render an AST back to source (canonical spacing). */
export function conditionToString(ast: ConditionAst): string {
  const lit = (v: number | string | boolean): string =>
    typeof v === 'string' && !/^[A-Za-z_][\w.:-]*$/.test(v) ? `'${v}'` : String(v);
  switch (ast.op) {
    case 'true':
    case 'false':
      return ast.op;
    case 'and':
    case 'or':
      return ast.args
        .map((x) =>
          x.op === 'and' || x.op === 'or' ? `(${conditionToString(x)})` : conditionToString(x),
        )
        .join(` ${ast.op} `);
    case 'not':
      return `not ${ast.arg.op === 'and' || ast.arg.op === 'or' ? `(${conditionToString(ast.arg)})` : conditionToString(ast.arg)}`;
    case 'cmp':
      return `${ast.path} ${ast.cmp} ${lit(ast.value)}`;
    case 'in':
      return `${ast.path} in [${ast.values.map(lit).join(', ')}]`;
    case 'flag':
      return `flag:${ast.key}`;
    case 'truthy':
      return ast.path;
  }
}

export interface Explanation {
  text: string;
  /** The value the leaf saw (null for unknown paths and boolean nodes). */
  value: CondValue;
  result: boolean;
  children: Explanation[];
}

/** Explain why a condition did or did not hold (for the UI, section 6). Pure. */
export function explain(ast: ConditionAst, env: CondEnv): Explanation {
  const node = (value: CondValue, children: Explanation[] = []): Explanation => ({
    text: conditionToString(ast),
    value,
    result: evaluate(ast, env),
    children,
  });
  switch (ast.op) {
    case 'and':
    case 'or':
      return node(
        null,
        ast.args.map((x) => explain(x, env)),
      );
    case 'not':
      return node(null, [explain(ast.arg, env)]);
    case 'cmp':
    case 'in':
    case 'truthy':
      return node(resolvePath(env, ast.path));
    case 'flag':
      return node(resolvePath(env, `flag:${ast.key}`));
    default:
      return node(null);
  }
}

/** Convenience: does an actor id look like one (used by plan validation)? */
export function isActorId(s: WorldState, id: string): id is ActorId {
  return s.actors[id as ActorId] !== undefined;
}
