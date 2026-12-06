/**
 * Small numerical building blocks. Nothing here knows about choice models.
 *
 * Every random number in the lab comes from `seededRandom`, so a seed plus a
 * set of controls determines a run exactly. It is a teaching tool, not a
 * cryptographic generator.
 */

/** Linear congruential generator (Numerical Recipes constants). */
export function seededRandom(seed) {
  let state = (Math.abs(Math.trunc(seed)) || 1) % 4294967296;
  return function next() {
    state = (1664525 * state + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** One standard normal draw by the Box-Muller transform. */
export function normal(random) {
  let u = 0;
  while (u === 0) u = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

export function dot(a, b) {
  let total = 0;
  for (let k = 0; k < a.length; k += 1) total += a[k] * b[k];
  return total;
}

/** Softmax with the maximum removed first, so large scores cannot overflow. */
export function softmax(values) {
  const top = Math.max(...values);
  const weights = values.map(value => Math.exp(value - top));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map(weight => weight / total);
}

export function logistic(value) {
  return value >= 0
    ? 1 / (1 + Math.exp(-value))
    : Math.exp(value) / (1 + Math.exp(value));
}

export function zeros(n) {
  return new Array(n).fill(0);
}

export function zeroMatrix(rows, columns = rows) {
  return Array.from({ length: rows }, () => new Array(columns).fill(0));
}

export function copyMatrix(matrix) {
  return matrix.map(row => row.slice());
}

/** Gauss-Jordan elimination with partial pivoting. Throws if near-singular. */
export function solveLinear(system, right) {
  const n = right.length;
  const a = system.map((row, i) => [...row, right[i]]);
  for (let column = 0; column < n; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < n; row += 1) {
      if (Math.abs(a[row][column]) > Math.abs(a[pivot][column])) pivot = row;
    }
    if (Math.abs(a[pivot][column]) < 1e-12) throw new Error("singular system");
    [a[column], a[pivot]] = [a[pivot], a[column]];
    const scale = a[column][column];
    for (let k = column; k <= n; k += 1) a[column][k] /= scale;
    for (let row = 0; row < n; row += 1) {
      if (row === column) continue;
      const factor = a[row][column];
      if (factor === 0) continue;
      for (let k = column; k <= n; k += 1) a[row][k] -= factor * a[column][k];
    }
  }
  return a.map(row => row[n]);
}

/** Matrix times vector. */
export function apply(matrix, vector) {
  return matrix.map(row => dot(row, vector));
}

export function norm(vector) {
  return Math.sqrt(dot(vector, vector));
}

export function scale(vector, factor) {
  return vector.map(value => value * factor);
}

export function frobenius(matrix) {
  let total = 0;
  for (const row of matrix) for (const value of row) total += value * value;
  return Math.sqrt(total);
}

/**
 * Leading eigenvector of a symmetric positive semidefinite operator, given
 * only as a function `v -> Mv`. Deterministic start, so results repeat.
 */
export function leadingEigenvector(operator, n, { iterations = 400, seed = 11 } = {}) {
  const random = seededRandom(seed);
  let vector = Array.from({ length: n }, () => normal(random));
  let length = norm(vector);
  if (length < 1e-12) return { vector: zeros(n), value: 0 };
  vector = scale(vector, 1 / length);
  let value = 0;
  for (let step = 0; step < iterations; step += 1) {
    const next = operator(vector);
    length = norm(next);
    if (length < 1e-14) return { vector, value: 0 };
    vector = scale(next, 1 / length);
    value = length;
  }
  return { vector, value };
}

export function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function standardError(values) {
  if (values.length < 2) return 0;
  const average = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0)
    / (values.length - 1);
  return Math.sqrt(variance / values.length);
}

export function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/** Display rounding. Calculations keep full precision; only output is rounded. */
export function fmt(value, digits = 2) {
  if (!Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(digits));
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(digits);
}

export function fmtSigned(value, digits = 2) {
  const text = fmt(Math.abs(value), digits);
  if (Number(text) === 0) return text;
  return (value < 0 ? "−" : "+") + text;
}
