/**
 * Factoring a *known* interaction matrix into target and context vectors.
 *
 * This is a different question from estimating a model from choices, and the
 * lab keeps them apart: here U is given and we ask how small a rank can
 * describe it. Error is measured only on the off-diagonal entries, because the
 * diagonal is never used by the model and is therefore free.
 */

import { seededRandom, normal, solveLinear, zeroMatrix, dot } from "./num.js";
import { interactionFromFactors, offDiagonalRMSE } from "./model.js";

/** Ridge-regularised normal equations for one row of a factor matrix. */
function leastSquares(rows, values, rank, ridge = 1e-8) {
  const system = zeroMatrix(rank);
  const right = new Array(rank).fill(0);
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    for (let a = 0; a < rank; a += 1) {
      right[a] += row[a] * values[index];
      for (let b = 0; b < rank; b += 1) system[a][b] += row[a] * row[b];
    }
  }
  for (let a = 0; a < rank; a += 1) system[a][a] += ridge;
  try {
    return solveLinear(system, right);
  } catch {
    return new Array(rank).fill(0);
  }
}

/**
 * Alternating least squares on the off-diagonal entries: hold the context
 * vectors and solve every target vector, then swap. Each half-step is a linear
 * problem, so the error never increases, but the limit may be a local optimum.
 */
export function alternatingLeastSquares(matrix, rank, { seed = 1, rounds = 150 } = {}) {
  const n = matrix.length;
  const random = seededRandom(seed);
  let target = Array.from({ length: n }, () =>
    Array.from({ length: rank }, () => 0.5 * normal(random)));
  let context = Array.from({ length: n }, () =>
    Array.from({ length: rank }, () => 0.5 * normal(random)));
  for (let round = 0; round < rounds; round += 1) {
    for (let x = 0; x < n; x += 1) {
      const rows = [];
      const values = [];
      for (let z = 0; z < n; z += 1) {
        if (z === x) continue;
        rows.push(context[z]);
        values.push(matrix[x][z]);
      }
      target[x] = leastSquares(rows, values, rank);
    }
    for (let z = 0; z < n; z += 1) {
      const rows = [];
      const values = [];
      for (let x = 0; x < n; x += 1) {
        if (x === z) continue;
        rows.push(target[x]);
        values.push(matrix[x][z]);
      }
      context[z] = leastSquares(rows, values, rank);
    }
  }
  return { target, context, rmse: offDiagonalRMSE(matrix, interactionFromFactors(target, context)) };
}

/**
 * An exact factorisation at rank n - 1, available for every matrix because the
 * diagonal is unconstrained.
 *
 * Fix the target matrix to T = [I ; 1] (the identity stacked on a row of
 * ones). For each context item z the n - 1 equations <t_x, c_z> = U[x][z],
 * x != z, have a unique solution: dropping row z leaves either the identity or
 * the identity missing coordinate z with the all-ones row supplying it.
 */
export function exactFactorization(matrix) {
  const n = matrix.length;
  const rank = n - 1;
  const target = [];
  for (let x = 0; x < n - 1; x += 1) {
    const row = new Array(rank).fill(0);
    row[x] = 1;
    target.push(row);
  }
  target.push(new Array(rank).fill(1));
  const context = [];
  for (let z = 0; z < n; z += 1) {
    const rows = [];
    const values = [];
    for (let x = 0; x < n; x += 1) {
      if (x === z) continue;
      rows.push(target[x]);
      values.push(matrix[x][z]);
    }
    try {
      context.push(solveLinear(rows, values));
    } catch {
      return null;
    }
  }
  return { target, context, rmse: offDiagonalRMSE(matrix, interactionFromFactors(target, context)) };
}

/** Rank 1 .. maxRank, each with several fixed-seed restarts. */
export function factorAtAllRanks(matrix, { maxRank, restarts = 10 } = {}) {
  const n = matrix.length;
  const top = Math.min(maxRank ?? n - 1, n - 1);
  const records = [];
  let previous = null;
  for (let rank = 1; rank <= top; rank += 1) {
    let best = null;
    if (rank === n - 1) {
      best = exactFactorization(matrix);
      if (best) best.method = "exact construction";
    }
    if (!best) {
      for (let restart = 0; restart < restarts; restart += 1) {
        const candidate = alternatingLeastSquares(matrix, rank, { seed: 7300 + 100 * rank + restart });
        if (!best || candidate.rmse < best.rmse) best = candidate;
      }
      best.method = `alternating least squares, ${restarts} starts`;
    }
    // A higher rank can never need a worse fit: fall back to padding the
    // previous solution with a zero coordinate if a local optimum is worse.
    if (previous && best.rmse > previous.rmse + 1e-12) {
      const padded = {
        target: previous.target.map(row => [...row, 0]),
        context: previous.context.map(row => [...row, 0]),
        method: "padded lower-rank solution",
      };
      padded.rmse = offDiagonalRMSE(matrix, interactionFromFactors(padded.target, padded.context));
      if (padded.rmse < best.rmse) best = padded;
    }
    records.push({ rank, ...best, reconstruction: interactionFromFactors(best.target, best.context) });
    previous = best;
  }
  return records;
}

/** The contribution of each coordinate to one reconstructed entry. */
export function cellBreakdown(target, context, x, z) {
  const terms = target[x].map((value, k) => ({
    coordinate: k + 1,
    target: value,
    context: context[z][k],
    product: value * context[z][k],
  }));
  return { terms, total: dot(target[x], context[z]) };
}
