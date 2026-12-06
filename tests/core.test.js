import test from "node:test";
import assert from "node:assert/strict";
import {
  interactionFromFactors, menuProbabilities, menuScores, advantageMatrix,
  pairwiseWinMatrix, symmetricPart, centerOffDiagonal, logOddsShift,
  iiaDeviation, mnlProbabilities, centeredOffDiagonalRMSE,
} from "../src/model.js";
import {
  hodgeSplit, triangleCurls, threeCycles, stochasticTransitivity, rankings,
  preferencePlane, transitivityReport,
} from "../src/transitivity.js";
import { logistic, frobenius } from "../src/num.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test("probabilities are normalised and use the directed interaction", () => {
  const matrix = [[0, 0.4, -0.2], [0.1, 0, 0.5], [-0.3, 0.2, 0]];
  const probabilities = menuProbabilities(matrix, [0, 1, 2]);
  close(probabilities.reduce((s, p) => s + p, 0), 1);
  close(menuScores(matrix, [0, 1, 2])[0], 0.4 - 0.2);
  close(menuScores(matrix, [0, 1])[0], 0.4);
});

test("a pairwise menu sees only the advantage matrix", () => {
  const matrix = [[0, 0.7, 0.1], [-0.2, 0, 0.4], [0.3, 0.9, 0]];
  const advantage = advantageMatrix(matrix);
  const wins = pairwiseWinMatrix(matrix);
  for (let x = 0; x < 3; x += 1) {
    for (let z = 0; z < 3; z += 1) {
      if (x === z) continue;
      close(advantage[x][z], -advantage[z][x]);
      close(wins[x][z], logistic(advantage[x][z]));
      close(menuProbabilities(matrix, [x, z])[0], logistic(advantage[x][z]));
    }
  }
});

test("adding the symmetric part leaves pairs alone and moves triples", () => {
  const matrix = [[0, 0.5, -0.1], [0.2, 0, 0.3], [0.4, -0.2, 0]];
  const bump = [[0, 0.6, 0.6], [0.6, 0, -0.4], [0.6, -0.4, 0]];
  const shifted = matrix.map((row, x) => row.map((value, z) => value + bump[x][z]));
  const before = advantageMatrix(matrix);
  const after = advantageMatrix(shifted);
  before.forEach((row, x) => row.forEach((value, z) => close(value, after[x][z], 1e-12)));
  close(menuProbabilities(matrix, [0, 1])[0], menuProbabilities(shifted, [0, 1])[0]);
  assert.ok(Math.abs(
    menuProbabilities(matrix, [0, 1, 2])[0] - menuProbabilities(shifted, [0, 1, 2])[0],
  ) > 1e-3);
  assert.ok(frobenius(symmetricPart(bump)) > 0);
});

test("a common shift of the off-diagonal entries changes nothing", () => {
  const matrix = [[0, 0.3, -0.2], [0.5, 0, 0.1], [-0.4, 0.2, 0]];
  const shifted = matrix.map((row, x) => row.map((v, z) => (x === z ? 0 : v + 1.7)));
  for (const menu of [[0, 1], [0, 2], [0, 1, 2]]) {
    const a = menuProbabilities(matrix, menu);
    const b = menuProbabilities(shifted, menu);
    a.forEach((value, k) => close(value, b[k]));
  }
  close(centeredOffDiagonalRMSE(matrix, shifted), 0);
  assert.deepEqual(centerOffDiagonal(shifted).map(r => r.map(v => +v.toFixed(9))),
    centerOffDiagonal(matrix).map(r => r.map(v => +v.toFixed(9))));
});

test("constant columns give exact IIA and an equivalent MNL", () => {
  const g = [0.2, -0.5, 0.9, 0.1];
  const matrix = g.map((_, x) => g.map((value, z) => (x === z ? 0 : value)));
  close(iiaDeviation(matrix).worst, 0);
  const theta = g.map(value => -value);
  for (const menu of [[0, 1], [1, 2, 3], [0, 1, 2, 3]]) {
    const cdm = menuProbabilities(matrix, menu);
    const mnl = mnlProbabilities(theta, menu);
    cdm.forEach((value, k) => close(value, mnl[k]));
  }
  const report = transitivityReport(matrix);
  close(report.hodge.cyclicity, 0);
  assert.ok(report.isGradient);
});

test("constant rows are Bradley-Terry on pairs but break IIA by menu size", () => {
  const theta = [0.6, 0.1, -0.4];
  const matrix = theta.map(value => theta.map((_, z) => value)).map((row, x) =>
    row.map((value, z) => (x === z ? 0 : value)));
  const report = transitivityReport(matrix);
  assert.ok(report.isGradient);
  close(report.hodge.cyclicity, 0);
  for (let x = 0; x < 3; x += 1) {
    for (let z = 0; z < 3; z += 1) {
      if (x === z) continue;
      close(report.wins[x][z], logistic(theta[x] - theta[z]));
    }
  }
  assert.ok(iiaDeviation(matrix).worst > 0);
  close(logOddsShift(matrix, 0, 1, 2), theta[0] - theta[1]);
});

test("a gradient flow satisfies all three transitivity conditions", () => {
  const theta = [1.2, 0.4, -0.3, -1.1];
  const matrix = theta.map((value, x) => theta.map((other, z) => (x === z ? 0 : value - other)));
  const report = transitivityReport(matrix);
  for (const level of ["weak", "moderate", "strong"]) {
    assert.ok(report.levels[level].satisfied, level);
    assert.ok(report.levels[level].tested > 0);
  }
  assert.equal(report.cycles.length, 0);
  assert.equal(report.rankings.condorcet, 0);
  assert.ok(report.rankings.ordersAgree);
  assert.ok(!report.plane.wraps);
});

test("rank one is enough for rock paper scissors", () => {
  // Items placed around the origin of the (target, context) plane.
  const target = [[1], [0], [-1]];
  const context = [[0], [1], [-1]];
  const matrix = interactionFromFactors(target, context);
  const report = transitivityReport(matrix);
  assert.equal(report.cycles.length, 1);
  assert.ok(!report.levels.weak.satisfied);
  assert.ok(report.hodge.cyclicity > 0.5);
  assert.ok(report.plane.wraps);
  assert.equal(report.rankings.condorcet, null);
  // Every triangle curl equals the sum of the three advantages.
  const [cycle] = report.cycles;
  const [i, j, k] = cycle.items;
  close(cycle.curl, report.advantage[i][j] + report.advantage[j][k] + report.advantage[k][i]);
});

test("the Hodge split is orthogonal and its energies add up", () => {
  const matrix = [
    [0, 0.8, -0.3, 0.5],
    [-0.1, 0, 0.9, -0.6],
    [0.7, -0.4, 0, 0.2],
    [-0.5, 0.3, 0.6, 0],
  ];
  const advantage = advantageMatrix(matrix);
  const split = hodgeSplit(advantage);
  close(split.energy.gradient + split.energy.cyclic, split.energy.total, 1e-8);
  let inner = 0;
  for (let x = 0; x < 4; x += 1) {
    for (let z = 0; z < 4; z += 1) inner += split.gradient[x][z] * split.cyclic[x][z];
  }
  close(inner, 0, 1e-8);
  // The gradient part carries no curl; the cyclic part carries all of it.
  for (const entry of triangleCurls(split.gradient)) close(entry.curl, 0, 1e-9);
  triangleCurls(advantage).forEach((entry, index) => {
    close(entry.curl, triangleCurls(split.cyclic)[index].curl, 1e-9);
  });
  close(split.potential.reduce((s, v) => s + v, 0), 0, 1e-9);
});

test("the potential is the least-squares Bradley-Terry fit of the advantages", () => {
  const advantage = advantageMatrix([
    [0, 0.9, -0.2, 0.4],
    [0.1, 0, 0.7, -0.3],
    [0.6, -0.5, 0, 0.8],
    [-0.2, 0.4, 0.3, 0],
  ]);
  const { potential } = hodgeSplit(advantage);
  const loss = (theta) => {
    let total = 0;
    for (let x = 0; x < 4; x += 1) {
      for (let z = x + 1; z < 4; z += 1) total += (advantage[x][z] - theta[x] + theta[z]) ** 2;
    }
    return total;
  };
  const base = loss(potential);
  for (let item = 0; item < 4; item += 1) {
    for (const step of [0.05, -0.05]) {
      const nudged = potential.slice();
      nudged[item] += step;
      assert.ok(loss(nudged) >= base - 1e-12);
    }
  }
});

test("the preference plane reproduces a rank-two advantage flow exactly", () => {
  const target = [[0.9], [0.1], [-0.6], [0.4]];
  const context = [[0.2], [0.8], [0.3], [-0.7]];
  const matrix = interactionFromFactors(target, context);
  const advantage = advantageMatrix(matrix);
  const plane = preferencePlane(advantage);
  close(plane.explained, 1, 1e-6);
  for (let x = 0; x < 4; x += 1) {
    for (let z = 0; z < 4; z += 1) {
      const px = plane.coordinates[x];
      const pz = plane.coordinates[z];
      const cross = px.x * pz.y - px.y * pz.x;
      close(plane.lambda * cross, advantage[x][z], 1e-6);
    }
  }
});

test("transitivity levels form a hierarchy", () => {
  const matrix = [
    [0, 0.45, 0.1, -0.2],
    [0.05, 0, 0.6, 0.3],
    [0.2, -0.1, 0, 0.55],
    [0.35, 0.15, -0.25, 0],
  ];
  const wins = pairwiseWinMatrix(matrix);
  const levels = stochasticTransitivity(wins);
  assert.ok(levels.weak.violations.length <= levels.moderate.violations.length);
  assert.ok(levels.moderate.violations.length <= levels.strong.violations.length);
  const order = rankings(advantageMatrix(matrix), wins);
  assert.equal(order.borda.length, 4);
  close(order.borda.reduce((s, v) => s + v, 0), 0, 1e-9);
});
