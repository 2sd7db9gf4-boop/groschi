/**
 * Калькулятор для поля суми.
 * Розуміє: 1200+1200, 1035x3, 1035*3, 50к, 1,5к, 226+144-20, 300/2
 * Повертає суму в гривнях (до копійок) або null, якщо вираз некоректний.
 */
export function evaluate(expr: string): number | null {
  const s = expr.replace(/\s+/g, '').replace(/,/g, '.').toLowerCase();
  if (!s) return null;

  const tokens: (number | string)[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      let num = parseFloat(s.slice(i, j));
      if (Number.isNaN(num)) return null;
      if (s[j] === 'к' || s[j] === 'k') {
        num *= 1000;
        j++;
      }
      tokens.push(num);
      i = j;
    } else if (ch === '+' || ch === '-' || ch === '−') {
      tokens.push(ch === '+' ? '+' : '-');
      i++;
    } else if ('*×xх'.includes(ch)) {
      tokens.push('*');
      i++;
    } else if (ch === '/' || ch === '÷') {
      tokens.push('/');
      i++;
    } else {
      return null;
    }
  }

  // Якщо вираз закінчується оператором (людина ще друкує) — ігноруємо його
  while (tokens.length && typeof tokens[tokens.length - 1] === 'string') tokens.pop();
  if (!tokens.length || typeof tokens[0] !== 'number') return null;

  // Спочатку множення/ділення
  const terms: (number | string)[] = [tokens[0]];
  for (let k = 1; k < tokens.length; k += 2) {
    const op = tokens[k];
    const n = tokens[k + 1];
    if (typeof op !== 'string' || typeof n !== 'number') return null;
    if (op === '*' || op === '/') {
      const prev = terms.pop() as number;
      terms.push(op === '*' ? prev * n : prev / n);
    } else {
      terms.push(op, n);
    }
  }
  // Потім додавання/віднімання
  let res = terms[0] as number;
  for (let k = 1; k < terms.length; k += 2) {
    const n = terms[k + 1] as number;
    res = terms[k] === '+' ? res + n : res - n;
  }
  if (!Number.isFinite(res)) return null;
  return Math.round(res * 100) / 100;
}

/** Чи містить вираз хоча б одну дію (тоді показуємо «= результат») */
export function hasOperation(expr: string): boolean {
  return /[+\-−*×xх/÷кk]/i.test(expr.replace(/^-/, ''));
}
