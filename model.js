/**
 * The context-dependent random utility model (CDM), and the quantities the lab
 * reads off it.
 *
 * An interaction matrix U holds one number per ordered pair: U[x][z] is the
 * effect of *context item z* on *target item x*. The diagonal is never used,
 * because an item is not its own context; the lab stores zeros there and the
 * scoring functions skip it.
 *
 *   s_x(S) = sum over z in S, z != x, of U[x][z]
 *   P(x|S) = exp(s_x(S)) / sum over y in S of exp(s_y(S))
 *
 * In the low-rank construction each item carries a target vector t_x and a
 * context vector c_x of length r, and U[x][z] = <t_x, c_z>.
 */

import { dot, softmax, logistic, zeroMatrix, frobenius } from "./num.js";

/** U = T C^T, with the unused diagonal written as zero. */
export function interactionFromFactors(target, context) {
  const n = target.length;
  const matrix = zeroMatrix(n);
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) {
      matrix[x][z] = x === z ? 0 : dot(target[x], context[z]);
    }
  }
  return matrix;
}

/** The full product including the diagonal, for display only. */
export function factorProduct(target, context) {
  return target.map(t => context.map(c => dot(t, c)));
}

export function menuScores(matrix, menu) {
  return menu.map(x => {
    let score = 0;
    for (const z of menu) if (z !== x) score += matrix[x][z];
    return score;
  });
}

export function menuProbabilities(matrix, menu) {
  return softmax(menuScores(matrix, menu));
}

/** Ordinary multinomial logit: one score per item, no context term. */
export function mnlProbabilities(utilities, menu) {
  return softmax(menu.map(x => utilities[x]));
}

/**
 * The advantage matrix A[x][z] = U[x][z] - U[z][x]: skew-symmetric, and the
 * *only* part of U that a pairwise menu can see, since
 * P(x|{x,z}) = logistic(A[x][z]).
 */
export function advantageMatrix(matrix) {
  const n = matrix.length;
  const advantage = zeroMatrix(n);
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) {
      advantage[x][z] = x === z ? 0 : matrix[x][z] - matrix[z][x];
    }
  }
  return advantage;
}

/** The symmetric part, invisible in pairs and visible from size three up. */
export function symmetricPart(matrix) {
  const n = matrix.length;
  const symmetric = zeroMatrix(n);
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) {
      symmetric[x][z] = x === z ? 0 : (matrix[x][z] + matrix[z][x]) / 2;
    }
  }
  return symmetric;
}

/** P[x][z] = P(x | {x,z}); the diagonal is set to 1/2 by convention. */
export function pairwiseWinMatrix(matrix) {
  const advantage = advantageMatrix(matrix);
  return advantage.map((row, x) => row.map((value, z) => (x === z ? 0.5 : logistic(value))));
}

/** Rebuild an interaction matrix from pairwise win probabilities, if asked. */
export function advantageFromWins(wins) {
  return wins.map((row, x) => row.map((p, z) => (x === z ? 0 : Math.log(p / (1 - p)))));
}

export function offDiagonalValues(matrix) {
  const values = [];
  for (let x = 0; x < matrix.length; x += 1) {
    for (let z = 0; z < matrix.length; z += 1) if (x !== z) values.push(matrix[x][z]);
  }
  return values;
}

export function offDiagonalMean(matrix) {
  const values = offDiagonalValues(matrix);
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

/**
 * Adding the same constant to every off-diagonal entry shifts every score in a
 * menu by the same amount, so choice probabilities do not move. Recovery error
 * is therefore measured after removing each matrix's own off-diagonal mean.
 */
export function centerOffDiagonal(matrix) {
  const shift = offDiagonalMean(matrix);
  return matrix.map((row, x) => row.map((value, z) => (x === z ? 0 : value - shift)));
}

export function offDiagonalRMSE(original, estimate) {
  const n = original.length;
  let total = 0;
  let count = 0;
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) {
      if (x === z) continue;
      total += (original[x][z] - estimate[x][z]) ** 2;
      count += 1;
    }
  }
  return Math.sqrt(total / Math.max(1, count));
}

export function centeredOffDiagonalRMSE(original, estimate) {
  return offDiagonalRMSE(centerOffDiagonal(original), centerOffDiagonal(estimate));
}

/** Mean negative log-likelihood of the observed winners, and top-1 accuracy. */
export function evaluateMatrix(matrix, rows) {
  if (rows.length === 0) return { nll: NaN, accuracy: NaN };
  let total = 0;
  let correct = 0;
  for (const { menu, chosen } of rows) {
    const probabilities = menuProbabilities(matrix, menu);
    const index = menu.indexOf(chosen);
    total -= Math.log(Math.max(probabilities[index], 1e-12));
    let best = 0;
    for (let k = 1; k < menu.length; k += 1) if (probabilities[k] > probabilities[best]) best = k;
    if (menu[best] === chosen) correct += 1;
  }
  return { nll: total / rows.length, accuracy: correct / rows.length };
}

/**
 * Adding item z to a menu multiplies the odds of x against y by
 * exp(U[x][z] - U[y][z]). This single number is the whole of the model's
 * context effect, so it is reported directly rather than inferred from a plot.
 */
export function logOddsShift(matrix, x, y, z) {
  if (z === x || z === y) return 0;
  return matrix[x][z] - matrix[y][z];
}

/** Independence of irrelevant alternatives holds exactly iff every column of U is constant. */
export function iiaDeviation(matrix) {
  const n = matrix.length;
  let worst = 0;
  let pair = null;
  for (let z = 0; z < n; z += 1) {
    for (let x = 0; x < n; x += 1) {
      if (x === z) continue;
      for (let y = 0; y < n; y += 1) {
        if (y === z || y === x) continue;
        const shift = Math.abs(matrix[x][z] - matrix[y][z]);
        if (shift > worst) {
          worst = shift;
          pair = { target: x, rival: y, context: z, shift: matrix[x][z] - matrix[y][z] };
        }
      }
    }
  }
  return { worst, pair };
}

export function matrixEnergy(matrix) {
  return frobenius(matrix);
}

/** Raw stored parameter counts. These are not identifiable dimension counts. */
export function parameterCount(kind, n, rank) {
  if (kind === "mnl") return n;
  if (kind === "full") return n * (n - 1);
  return 2 * n * rank;
}
