/**
 * Transitivity: what the model says about pairs, and how far it sits from a
 * Bradley-Terry world.
 *
 * Pairwise behaviour depends only on the advantage matrix A[x][z] = U[x][z] -
 * U[z][x], through P(x|{x,z}) = logistic(A[x][z]). A is skew-symmetric, so it
 * is an edge flow on the complete graph, and on a complete graph every edge
 * flow splits uniquely and orthogonally into
 *
 *     A = A_gradient + A_cyclic,     A_gradient[x][z] = theta_x - theta_z
 *
 * (the Hodge decomposition; the complete graph's 2-skeleton has no holes, so
 * there is no harmonic term). The gradient part is exactly a Bradley-Terry
 * model with strengths theta, and the cyclic part is everything that no
 * ranking can explain. Hence the identity this lab is built around:
 *
 *     A is a gradient  <=>  every triangle sum A[x][y]+A[y][z]+A[z][x] is zero
 *                      <=>  pairs follow Bradley-Terry exactly
 *                      =>   strong stochastic transitivity holds.
 *
 * The least-squares potential on the complete graph has a closed form: with
 * the Laplacian nI - J and divergence A1, the centred solution is
 *
 *     theta_x = (1/n) * sum over z of A[x][z]
 *
 * which is the mean advantage of x, i.e. a Borda score read in log-odds.
 */

import { logistic, zeroMatrix, frobenius, leadingEigenvector, norm, apply } from "./num.js";
import { advantageMatrix, pairwiseWinMatrix } from "./model.js";

/** Split an advantage matrix into its gradient and cyclic parts. */
export function hodgeSplit(advantage) {
  const n = advantage.length;
  const potential = advantage.map(row => row.reduce((sum, value) => sum + value, 0) / n);
  const gradient = zeroMatrix(n);
  const cyclic = zeroMatrix(n);
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) {
      if (x === z) continue;
      gradient[x][z] = potential[x] - potential[z];
      cyclic[x][z] = advantage[x][z] - gradient[x][z];
    }
  }
  const total = frobenius(advantage);
  const gradientEnergy = frobenius(gradient);
  const cyclicEnergy = frobenius(cyclic);
  return {
    potential,
    gradient,
    cyclic,
    energy: {
      total: total ** 2,
      gradient: gradientEnergy ** 2,
      cyclic: cyclicEnergy ** 2,
    },
    // Share of pairwise structure that no ranking can account for.
    cyclicity: total < 1e-12 ? 0 : (cyclicEnergy / total) ** 2,
  };
}

/** Signed triangle sums. Zero on every triangle means the flow is a gradient. */
export function triangleCurls(advantage, { limit = 0 } = {}) {
  const n = advantage.length;
  const curls = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      for (let k = j + 1; k < n; k += 1) {
        curls.push({
          items: [i, j, k],
          curl: advantage[i][j] + advantage[j][k] + advantage[k][i],
        });
      }
    }
  }
  curls.sort((a, b) => Math.abs(b.curl) - Math.abs(a.curl));
  return limit > 0 ? curls.slice(0, limit) : curls;
}

/** Directed edges of the majority tournament, oriented by P > 1/2. */
export function dominanceEdges(advantage) {
  const n = advantage.length;
  const edges = [];
  for (let x = 0; x < n; x += 1) {
    for (let z = x + 1; z < n; z += 1) {
      const value = advantage[x][z];
      const from = value >= 0 ? x : z;
      const to = value >= 0 ? z : x;
      edges.push({ from, to, advantage: Math.abs(value), probability: logistic(Math.abs(value)) });
    }
  }
  return edges;
}

/** Every three-item cycle in the majority tournament. */
export function threeCycles(advantage) {
  const n = advantage.length;
  const beats = (x, z) => advantage[x][z] > 0;
  const cycles = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (j === i) continue;
      for (let k = 0; k < n; k += 1) {
        if (k === i || k === j) continue;
        if (i < j && i < k && beats(i, j) && beats(j, k) && beats(k, i)) {
          cycles.push({
            items: [i, j, k],
            curl: advantage[i][j] + advantage[j][k] + advantage[k][i],
          });
        }
      }
    }
  }
  return cycles.sort((a, b) => Math.abs(b.curl) - Math.abs(a.curl));
}

/**
 * The three standard stochastic transitivity conditions, each checked on every
 * ordered triple where x is at least as likely as y and y at least as likely
 * as z in their pairwise contests.
 *
 *   weak:     p_xz >= 1/2
 *   moderate: p_xz >= min(p_xy, p_yz)
 *   strong:   p_xz >= max(p_xy, p_yz)
 */
export function stochasticTransitivity(wins, { tolerance = 1e-9 } = {}) {
  const n = wins.length;
  const levels = {
    weak: { satisfied: true, violations: [], tested: 0, worst: null },
    moderate: { satisfied: true, violations: [], tested: 0, worst: null },
    strong: { satisfied: true, violations: [], tested: 0, worst: null },
  };
  for (let x = 0; x < n; x += 1) {
    for (let y = 0; y < n; y += 1) {
      if (y === x) continue;
      for (let z = 0; z < n; z += 1) {
        if (z === x || z === y) continue;
        const pxy = wins[x][y];
        const pyz = wins[y][z];
        if (pxy < 0.5 || pyz < 0.5) continue;
        const pxz = wins[x][z];
        const bounds = {
          weak: 0.5,
          moderate: Math.min(pxy, pyz),
          strong: Math.max(pxy, pyz),
        };
        for (const level of ["weak", "moderate", "strong"]) {
          const record = levels[level];
          record.tested += 1;
          const slack = pxz - bounds[level];
          if (slack < -tolerance) {
            record.satisfied = false;
            const entry = { items: [x, y, z], pxy, pyz, pxz, required: bounds[level], slack };
            record.violations.push(entry);
            if (!record.worst || slack < record.worst.slack) record.worst = entry;
          }
        }
      }
    }
  }
  return levels;
}

/** Borda (mean advantage), Copeland (wins counted), and the Condorcet winner. */
export function rankings(advantage, wins) {
  const n = advantage.length;
  const borda = advantage.map(row => row.reduce((sum, value) => sum + value, 0) / n);
  const copeland = advantage.map((row, x) => {
    let total = 0;
    for (let z = 0; z < n; z += 1) if (z !== x && row[z] > 0) total += 1;
    return total;
  });
  const condorcet = copeland.indexOf(n - 1);
  const order = (scores) => scores
    .map((score, index) => ({ index, score }))
    .sort((a, b) => b.score - a.score)
    .map(entry => entry.index);
  const bordaOrder = order(borda);
  const copelandOrder = order(copeland);
  const agree = bordaOrder.every((item, position) => item === copelandOrder[position]);
  return {
    borda,
    copeland,
    condorcet: condorcet >= 0 ? condorcet : null,
    bordaOrder,
    copelandOrder,
    ordersAgree: agree,
    meanWin: wins.map((row, x) => {
      let total = 0;
      for (let z = 0; z < n; z += 1) if (z !== x) total += row[z];
      return total / Math.max(1, n - 1);
    }),
  };
}

/**
 * The dominant plane of the advantage flow.
 *
 * A skew matrix of rank two can be written A = lambda (u v^T - v u^T) with u, v
 * orthonormal, and then
 *
 *     A[x][z] = lambda * cross(p_x, p_z),   p_x = (u_x, v_x)
 *
 * so x beats z exactly when z lies counter-clockwise of x within half a turn.
 * For higher rank the leading plane is taken from the top eigenvector of
 * A^T A = -A^2, found by power iteration. The fraction of the flow it explains
 * is 2 lambda^2 / ||A||_F^2, because ||A||_F^2 = 2 sum of lambda_k^2.
 *
 * A pure gradient is the wedge of theta with the all-ones vector, so one plane
 * coordinate is the same for every item: the points land on a straight line,
 * every angle fits inside a half-plane, and no cycle can appear. Angular
 * spread past 180 degrees is therefore the geometric signature of a cycle.
 */
export function preferencePlane(advantage) {
  const n = advantage.length;
  const operator = vector => apply(advantage, apply(advantage, vector)).map(value => -value);
  const { vector: first, value } = leadingEigenvector(operator, n, { iterations: 500 });
  const image = apply(advantage, first);
  const length = norm(image);
  const total = frobenius(advantage) ** 2;
  if (length < 1e-10 || total < 1e-20) {
    return {
      coordinates: first.map(() => ({ x: 0, y: 0, angle: 0, radius: 0 })),
      lambda: 0,
      explained: 0,
      angularSpread: 0,
      wraps: false,
      degenerate: true,
    };
  }
  const second = image.map(entry => entry / length);
  // A ~ lambda (second * first^T - first * second^T); with p_x = (second_x, first_x)
  // this gives A[x][z] = lambda * cross(p_x, p_z).
  const lambda = length;
  const coordinates = [];
  for (let x = 0; x < n; x += 1) {
    const px = second[x];
    const py = first[x];
    coordinates.push({
      x: px,
      y: py,
      radius: Math.hypot(px, py),
      angle: Math.atan2(py, px),
    });
  }
  const angles = coordinates
    .filter(point => point.radius > 1e-9)
    .map(point => (point.angle + 2 * Math.PI) % (2 * Math.PI))
    .sort((a, b) => a - b);
  let spread = 0;
  if (angles.length > 1) {
    let widestGap = angles[0] + 2 * Math.PI - angles[angles.length - 1];
    for (let k = 1; k < angles.length; k += 1) {
      widestGap = Math.max(widestGap, angles[k] - angles[k - 1]);
    }
    spread = 2 * Math.PI - widestGap;
  }
  return {
    coordinates,
    lambda,
    eigenvalue: value,
    explained: Math.min(1, (2 * lambda ** 2) / total),
    angularSpread: spread,
    wraps: spread > Math.PI + 1e-9,
    degenerate: false,
  };
}

/** Everything the transitivity view needs, from one interaction matrix. */
export function transitivityReport(matrix) {
  const advantage = advantageMatrix(matrix);
  const wins = pairwiseWinMatrix(matrix);
  const hodge = hodgeSplit(advantage);
  const curls = triangleCurls(advantage);
  const cycles = threeCycles(advantage);
  return {
    advantage,
    wins,
    hodge,
    curls,
    cycles,
    plane: preferencePlane(advantage),
    levels: stochasticTransitivity(wins),
    rankings: rankings(advantage, wins),
    edges: dominanceEdges(advantage),
    maxCurl: curls.length ? Math.abs(curls[0].curl) : 0,
    isGradient: curls.every(entry => Math.abs(entry.curl) < 1e-9),
  };
}
