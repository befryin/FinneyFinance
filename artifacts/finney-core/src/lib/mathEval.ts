/**
 * CSP-safe recursive-descent arithmetic evaluator supporting +, -, *, /, unary +/-, and parentheses.
 * Returns null if the expression is invalid or evaluates to a non-finite number (e.g. 1/0).
 */
export function evaluateSafeMathExpression(input: string): number | null {
  const tokens: string[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[+\-*/()]/.test(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dots = 0;
      while (i < input.length && /[0-9.]/.test(input[i]!)) {
        if (input[i] === '.') {
          dots++;
          if (dots > 1) return null;
        }
        numStr += input[i];
        i++;
      }
      if (numStr === '.') return null;
      tokens.push(numStr);
      continue;
    }
    return null;
  }

  if (tokens.length === 0) return null;
  let pos = 0;

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
      const op = tokens[pos++]!;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
      const op = tokens[pos++]!;
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseFactor(): number | null {
    if (pos >= tokens.length) return null;
    const tok = tokens[pos]!;
    if (tok === '+') {
      pos++;
      return parseFactor();
    }
    if (tok === '-') {
      pos++;
      const inner = parseFactor();
      return inner === null ? null : -inner;
    }
    if (tok === '(') {
      pos++;
      const inner = parseExpression();
      if (inner === null || tokens[pos] !== ')') return null;
      pos++;
      return inner;
    }
    const num = Number(tok);
    if (!Number.isFinite(num)) return null;
    pos++;
    return num;
  }

  const result = parseExpression();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}
