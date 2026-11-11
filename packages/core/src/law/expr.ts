/**
 * Clause delta expressions (section 10): numbers, parameter names, + - * /, parentheses, and
 * unary minus. Parsed once into a tree; no eval. Deterministic IEEE arithmetic only.
 */
export type Expr =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string }
  | { k: 'neg'; e: Expr }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; a: Expr; b: Expr };

export class ExprError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExprError';
  }
}

function tokenize(src: string): string[] {
  const out: string[] = [];
  const re = /\s*(\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_]*|[-+*/()])/y;
  let i = 0;
  while (i < src.length) {
    if (/\s/.test(src[i] ?? '')) {
      i += 1;
      continue;
    }
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m || m[1] === undefined) throw new ExprError(`unexpected "${src.slice(i)}" in "${src}"`);
    out.push(m[1]);
    i = re.lastIndex;
  }
  return out;
}

/** Parse an expression such as `-0.04 * cutPct`. */
export function parseExpr(src: string): Expr {
  const toks = tokenize(src);
  let pos = 0;
  const peek = (): string | undefined => toks[pos];
  const take = (): string => {
    const t = toks[pos++];
    if (t === undefined) throw new ExprError(`unexpected end of "${src}"`);
    return t;
  };
  function primary(): Expr {
    const t = take();
    if (t === '(') {
      const e = sum();
      if (take() !== ')') throw new ExprError(`missing ")" in "${src}"`);
      return e;
    }
    if (t === '-') return { k: 'neg', e: primary() };
    if (t === '+') return primary();
    if (/^\d/.test(t)) return { k: 'num', v: Number(t) };
    if (/^[A-Za-z_]/.test(t)) return { k: 'var', name: t };
    throw new ExprError(`unexpected "${t}" in "${src}"`);
  }
  function product(): Expr {
    let e = primary();
    while (peek() === '*' || peek() === '/') {
      const op = take() as '*' | '/';
      e = { k: 'bin', op, a: e, b: primary() };
    }
    return e;
  }
  function sum(): Expr {
    let e = product();
    while (peek() === '+' || peek() === '-') {
      const op = take() as '+' | '-';
      e = { k: 'bin', op, a: e, b: product() };
    }
    return e;
  }
  const e = sum();
  if (pos !== toks.length)
    throw new ExprError(`trailing "${toks.slice(pos).join(' ')}" in "${src}"`);
  return e;
}

/** Names an expression reads. */
export function exprVars(e: Expr, out: Set<string> = new Set()): Set<string> {
  if (e.k === 'var') out.add(e.name);
  else if (e.k === 'neg') exprVars(e.e, out);
  else if (e.k === 'bin') {
    exprVars(e.a, out);
    exprVars(e.b, out);
  }
  return out;
}

export function evalExpr(e: Expr, vars: Readonly<Record<string, number>>): number {
  switch (e.k) {
    case 'num':
      return e.v;
    case 'var': {
      const v = vars[e.name];
      if (v === undefined) throw new ExprError(`unknown parameter "${e.name}"`);
      return v;
    }
    case 'neg':
      return -evalExpr(e.e, vars);
    case 'bin': {
      const a = evalExpr(e.a, vars);
      const b = evalExpr(e.b, vars);
      if (e.op === '+') return a + b;
      if (e.op === '-') return a - b;
      if (e.op === '*') return a * b;
      return b === 0 ? 0 : a / b;
    }
  }
}
