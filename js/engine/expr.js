// A tiny, safe expression language for world rules.
//
//   "silence > 6 and minutes > 10"
//   "intensity > 0.7 || density > 3"
//   "phase == 'drift' && every(16) && chance(0.4)"
//   "blooper.generation >= 5"
//
// No eval: expressions are tokenized and parsed into a tree, then evaluated
// against a context. Unknown names evaluate to 0 so a typo can't crash a world.

const OPS = {
  '||': 1, or: 1,
  '&&': 2, and: 2,
  '==': 3, '!=': 3, is: 3,
  '<': 4, '<=': 4, '>': 4, '>=': 4,
  '+': 5, '-': 5,
  '*': 6, '/': 6, '%': 6,
};

export function tokenize(src) {
  const tokens = [];
  let i = 0;
  const s = String(src);
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      let num = parseFloat(s.slice(i, j));
      // Unit suffixes: 4s, 2m, 500ms (all become seconds).
      const unit = s.slice(j).match(/^(ms|s|min|m)\b/);
      if (unit) {
        if (unit[1] === 'ms') num /= 1000;
        else if (unit[1] === 'm' || unit[1] === 'min') num *= 60;
        j += unit[1].length;
      }
      tokens.push({ t: 'num', v: num });
      i = j;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < s.length && s[j] !== ch) j++;
      tokens.push({ t: 'str', v: s.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_.]/.test(s[j])) j++;
      const word = s.slice(i, j);
      if (word === 'true' || word === 'false') tokens.push({ t: 'bool', v: word === 'true' });
      else if (word === 'and' || word === 'or' || word === 'is') tokens.push({ t: 'op', v: word });
      else if (word === 'not') tokens.push({ t: 'not' });
      else tokens.push({ t: 'id', v: word });
      i = j;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (['||', '&&', '==', '!=', '<=', '>='].includes(two)) { tokens.push({ t: 'op', v: two }); i += 2; continue; }
    if ('<>+-*/%'.includes(ch)) { tokens.push({ t: 'op', v: ch }); i++; continue; }
    if (ch === '!') { tokens.push({ t: 'not' }); i++; continue; }
    if (ch === '(') { tokens.push({ t: '(' }); i++; continue; }
    if (ch === ')') { tokens.push({ t: ')' }); i++; continue; }
    if (ch === ',') { tokens.push({ t: ',' }); i++; continue; }
    if (ch === '=') { tokens.push({ t: 'op', v: '==' }); i++; continue; }
    throw new Error(`Unexpected character "${ch}" in expression "${s}"`);
  }
  return tokens;
}

export function parse(src) {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function primary() {
    const tok = next();
    if (!tok) throw new Error(`Unexpected end of expression "${src}"`);
    if (tok.t === 'num' || tok.t === 'str' || tok.t === 'bool') return { k: 'lit', v: tok.v };
    if (tok.t === 'not') return { k: 'not', a: primary() };
    if (tok.t === 'op' && tok.v === '-') return { k: 'neg', a: primary() };
    if (tok.t === '(') {
      const e = expr(0);
      if (next()?.t !== ')') throw new Error(`Missing ")" in "${src}"`);
      return e;
    }
    if (tok.t === 'id') {
      if (peek()?.t === '(') {
        next();
        const args = [];
        if (peek()?.t !== ')') {
          args.push(expr(0));
          while (peek()?.t === ',') { next(); args.push(expr(0)); }
        }
        if (next()?.t !== ')') throw new Error(`Missing ")" after ${tok.v}( in "${src}"`);
        return { k: 'call', name: tok.v, args };
      }
      return { k: 'id', name: tok.v };
    }
    throw new Error(`Unexpected token in "${src}"`);
  }

  function expr(minPrec) {
    let left = primary();
    for (;;) {
      const tok = peek();
      if (!tok || tok.t !== 'op') break;
      const prec = OPS[tok.v];
      if (prec == null || prec < minPrec) break;
      next();
      const right = expr(prec + 1);
      left = { k: 'bin', op: tok.v, a: left, b: right };
    }
    return left;
  }

  const tree = expr(0);
  if (pos < tokens.length) throw new Error(`Unexpected extra input in "${src}"`);
  return tree;
}

const cache = new Map();

/** Compile once, evaluate many times. Returns (ctx) => value. */
export function compile(src) {
  if (typeof src === 'boolean') return () => src;
  if (cache.has(src)) return cache.get(src);
  const tree = parse(src);
  const fn = (ctx) => evaluate(tree, ctx);
  cache.set(src, fn);
  return fn;
}

/** Throws a readable error if an expression is invalid; returns true otherwise. */
export function check(src) {
  parse(src);
  return true;
}

function evaluate(node, ctx) {
  switch (node.k) {
    case 'lit': return node.v;
    case 'id': return resolve(ctx, node.name);
    case 'not': return !truthy(evaluate(node.a, ctx));
    case 'neg': return -num(evaluate(node.a, ctx));
    case 'call': {
      const fn = FUNCTIONS[node.name];
      if (!fn) return 0;
      return fn(ctx, ...node.args.map((a) => evaluate(a, ctx)));
    }
    case 'bin': {
      const { op } = node;
      if (op === '&&' || op === 'and') return truthy(evaluate(node.a, ctx)) && truthy(evaluate(node.b, ctx));
      if (op === '||' || op === 'or') return truthy(evaluate(node.a, ctx)) || truthy(evaluate(node.b, ctx));
      const a = evaluate(node.a, ctx);
      const b = evaluate(node.b, ctx);
      switch (op) {
        case '==': case 'is': return a == b; // eslint-disable-line eqeqeq
        case '!=': return a != b; // eslint-disable-line eqeqeq
        case '<': return num(a) < num(b);
        case '<=': return num(a) <= num(b);
        case '>': return num(a) > num(b);
        case '>=': return num(a) >= num(b);
        case '+': return num(a) + num(b);
        case '-': return num(a) - num(b);
        case '*': return num(a) * num(b);
        case '/': return num(b) === 0 ? 0 : num(a) / num(b);
        case '%': return num(b) === 0 ? 0 : num(a) % num(b);
        default: return 0;
      }
    }
    default: return 0;
  }
}

const truthy = (v) => !!v;
const num = (v) => (typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : Number(v) || 0);

function resolve(ctx, name) {
  if (ctx == null) return 0;
  if (typeof ctx.get === 'function') {
    const v = ctx.get(name);
    return v === undefined ? 0 : v;
  }
  let cur = ctx;
  for (const part of name.split('.')) {
    if (cur == null) return 0;
    cur = cur[part];
  }
  return cur === undefined ? 0 : cur;
}

const FUNCTIONS = {
  chance: (ctx, p) => (ctx.random ?? Math.random)() < num(p),
  every: (ctx, n) => {
    const bar = resolve(ctx, 'bar');
    return num(n) > 0 && bar % Math.round(num(n)) === 0;
  },
  between: (_ctx, x, a, b) => num(x) >= num(a) && num(x) <= num(b),
  min: (_ctx, ...xs) => Math.min(...xs.map(num)),
  max: (_ctx, ...xs) => Math.max(...xs.map(num)),
  abs: (_ctx, x) => Math.abs(num(x)),
};
