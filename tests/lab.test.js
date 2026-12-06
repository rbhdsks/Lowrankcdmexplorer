import test from "node:test";
import assert from "node:assert/strict";
import { factorAtAllRanks, exactFactorization, alternatingLeastSquares, cellBreakdown } from "../src/factorize.js";
import {
  interactionFromFactors, advantageMatrix, iiaDeviation, evaluateMatrix,
  centeredOffDiagonalRMSE,
} from "../src/model.js";

const menuNLL = (matrix, rows) => evaluateMatrix(matrix, rows).nll;
import { hodgeSplit, transitivityReport } from "../src/transitivity.js";
import { parseChoiceCSV, splitRows, generateChoices, sampleMenu, makeTruth } from "../src/data.js";
import { fitModel, runComparison, runScaling, modelMatrix } from "../src/estimate.js";
import { PRESETS, fromPotentialAndSimilarity } from "../src/presets.js";
import { seededRandom, normal } from "../src/num.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

function randomMatrix(n, seed) {
  const random = seededRandom(seed);
  const matrix = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) if (x !== z) matrix[x][z] = normal(random);
  }
  return matrix;
}

/* --------------------------------------------------------------- factoring */

test("rank n-1 reproduces any matrix exactly, because the diagonal is free", () => {
  for (const n of [3, 4, 5, 6]) {
    const matrix = randomMatrix(n, 40 + n);
    const fit = exactFactorization(matrix);
    assert.equal(fit.target[0].length, n - 1);
    close(fit.rmse, 0, 1e-9);
  }
});

test("the rank sweep never gets worse as the rank grows", () => {
  const records = factorAtAllRanks(randomMatrix(5, 91), { maxRank: 4, restarts: 6 });
  assert.equal(records.length, 4);
  for (let index = 1; index < records.length; index += 1) {
    assert.ok(records[index].rmse <= records[index - 1].rmse + 1e-9,
      `rank ${records[index].rank} worse than rank ${records[index].rank - 1}`);
  }
  close(records[records.length - 1].rmse, 0, 1e-8);
});

test("a matrix built at rank two is matched at rank two", () => {
  const random = seededRandom(5);
  const factor = () => Array.from({ length: 5 }, () => [normal(random), normal(random)]);
  const matrix = interactionFromFactors(factor(), factor());
  const fit = factorAtAllRanks(matrix, { maxRank: 2, restarts: 10 })[1];
  assert.ok(fit.rmse < 1e-6, `rmse ${fit.rmse}`);
});

test("a single start can land in a local optimum, which is why there are several", () => {
  // The claim the interface makes about this is worth holding the code to.
  const random = seededRandom(5);
  const factor = () => Array.from({ length: 5 }, () => [normal(random), normal(random)]);
  const matrix = interactionFromFactors(factor(), factor());
  const single = alternatingLeastSquares(matrix, 2, { seed: 3, rounds: 300 });
  assert.ok(single.rmse > 1e-3, "this seed is the known local optimum");
  assert.ok(factorAtAllRanks(matrix, { maxRank: 2, restarts: 10 })[1].rmse < single.rmse);
});

test("alternating least squares is deterministic for a given seed", () => {
  const matrix = randomMatrix(4, 12);
  const first = alternatingLeastSquares(matrix, 2, { seed: 99 });
  const second = alternatingLeastSquares(matrix, 2, { seed: 99 });
  assert.equal(first.rmse, second.rmse);
  assert.deepEqual(first.target, second.target);
});

test("a cell breakdown adds up to the entry it explains", () => {
  const fit = factorAtAllRanks(randomMatrix(4, 7), { maxRank: 3 })[1];
  const breakdown = cellBreakdown(fit.target, fit.context, 1, 2);
  close(breakdown.terms.reduce((sum, term) => sum + term.product, 0), breakdown.total, 1e-12);
});

/* ----------------------------------------------------------------- presets */

test("each preset shows the property it is there to show", () => {
  const by = id => PRESETS.find(preset => preset.id === id).build();

  const cycle = transitivityReport(by("cycle"));
  assert.equal(cycle.cycles.length, 1);
  assert.ok(cycle.hodge.cyclicity > 0.9);
  assert.ok(!cycle.levels.weak.satisfied);

  const ranking = by("ranking");
  close(iiaDeviation(ranking).worst, 0, 1e-12);
  const rankingReport = transitivityReport(ranking);
  close(rankingReport.hodge.cyclicity, 0, 1e-12);
  assert.ok(rankingReport.levels.strong.satisfied);

  // The point of this one: independence broken, transitivity untouched.
  const decoy = by("decoy");
  const decoyReport = transitivityReport(decoy);
  close(decoyReport.hodge.cyclicity, 0, 1e-12);
  assert.ok(decoyReport.levels.strong.satisfied);
  assert.ok(iiaDeviation(decoy).worst > 0.5);

  const mixed = transitivityReport(by("mixed"));
  assert.ok(mixed.cycles.length >= 1);
  assert.ok(mixed.hodge.cyclicity > 0 && mixed.hodge.cyclicity < 0.5);
});

test("a potential plus any symmetric term leaves the pairs Bradley-Terry", () => {
  const potential = [0.9, 0.2, -0.4, -0.7];
  const similarity = [
    [0, -1.3, 0.4, 0],
    [-1.3, 0, 0, 0.6],
    [0.4, 0, 0, -0.2],
    [0, 0.6, -0.2, 0],
  ];
  const matrix = fromPotentialAndSimilarity(potential, similarity);
  const advantage = advantageMatrix(matrix);
  for (let x = 0; x < 4; x += 1) {
    for (let z = 0; z < 4; z += 1) {
      if (x !== z) close(advantage[x][z], potential[x] - potential[z], 1e-12);
    }
  }
  close(hodgeSplit(advantage).cyclicity, 0, 1e-12);
  assert.ok(iiaDeviation(matrix).worst > 0);
});

/* -------------------------------------------------------------------- data */

test("menus respect the sampling mode", () => {
  const random = seededRandom(4);
  for (let draw = 0; draw < 60; draw += 1) {
    assert.equal(sampleMenu(5, "pairs", random).length, 2);
    assert.ok([2, 3].includes(sampleMenu(5, "mixed", random).length));
    const any = sampleMenu(5, "all", random);
    assert.ok(any.length >= 2 && any.length <= 5);
    assert.equal(new Set(any).size, any.length);
  }
});

test("the split is 70 / 15 / 15 and repeats for a seed", () => {
  const rows = Array.from({ length: 1000 }, (_, index) => ({ menu: [0, 1], chosen: index % 2 }));
  const split = splitRows(rows, 11);
  assert.equal(split.train.length, 700);
  assert.equal(split.validation.length, 150);
  assert.equal(split.test.length, 150);
  assert.deepEqual(splitRows(rows, 11).train[0], split.train[0]);
  assert.notDeepEqual(splitRows(rows, 12).train.map(r => r.chosen), split.train.map(r => r.chosen));
});

test("generated choices repeat exactly for a seed and vary without one", () => {
  const config = { n: 4, source: "lowrank", rank: 2, seed: 2026, observations: 300, mode: "mixed", scale: 0.9 };
  const a = generateChoices(config);
  const b = generateChoices(config);
  const c = generateChoices({ ...config, seed: 2027 });
  assert.deepEqual(a.rows, b.rows);
  assert.notDeepEqual(a.rows, c.rows);
  for (const row of a.rows) assert.ok(row.menu.includes(row.chosen));
});

test("a logit world carries no context structure", () => {
  const truth = makeTruth({ n: 5, source: "mnl", seed: 3 });
  assert.equal(truth.matrix, null);
  close(truth.utilities.reduce((sum, value) => sum + value, 0), 0, 1e-12);
});

/* ------------------------------------------------------------------ upload */

test("the CSV parser accepts a well-formed file", () => {
  const rows = ["menu,chosen"];
  for (let index = 0; index < 80; index += 1) {
    rows.push(index % 3 === 0 ? "Chai|Coffee|Juice,Coffee" : "Chai|Coffee,Chai");
  }
  const parsed = parseChoiceCSV(rows.join("\n"));
  assert.deepEqual(parsed.labels, ["Chai", "Coffee", "Juice"]);
  assert.equal(parsed.rows.length, 80);
  assert.deepEqual(parsed.menuSizes, [[2, 53], [3, 27]]);
  for (const row of parsed.rows) assert.ok(row.menu.includes(row.chosen));
});

test("the CSV parser refuses rather than guesses", () => {
  const body = (line, count = 80) => ["menu,chosen", ...new Array(count).fill(line)].join("\n");
  const cases = [
    ["", /empty/i],
    ["item,winner\nChai|Coffee,Chai", /menu,chosen/],
    [body("Chai|Coffee,Juice"), /not in its own menu/],
    [body("Chai,Chai"), /at least two items/],
    [body("Chai|Chai,Chai"), /repeats an item/],
    [body("Chai|Coffee,Chai", 10), /at least 60/],
    [body("Chai|Coffee,Chai").replace("menu,chosen", "menu,chosen") + "\nChai|Coffee,Chai,extra", /two are required/],
  ];
  for (const [text, pattern] of cases) {
    assert.throws(() => parseChoiceCSV(text), pattern, `should have refused: ${text.slice(0, 40)}`);
  }
  const twoItems = ["menu,chosen", ...new Array(80).fill("Chai|Coffee,Chai")].join("\n");
  assert.throws(() => parseChoiceCSV(twoItems), /distinct items/);
});

/* -------------------------------------------------------------- estimation */

test("a logit fit recovers the utilities it was generated from", () => {
  const truth = makeTruth({ n: 4, source: "mnl", seed: 8, scale: 0.8 });
  const data = generateChoices({
    n: 4, source: "mnl", seed: 8, observations: 12000, mode: "all", scale: 0.8,
  });
  const model = fitModel({ kind: "mnl", n: 4, train: data.train, validation: data.validation, seed: 1 });
  const centre = values => {
    const average = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.map(value => value - average);
  };
  const estimated = centre([...model.parameters]);
  truth.utilities.forEach((value, index) => {
    assert.ok(Math.abs(value - estimated[index]) < 0.12,
      `item ${index}: ${value} vs ${estimated[index]}`);
  });
  assert.equal(model.matrix, null);
  close(model.cyclicity, 0);
});

test("a full CDM fit lands near the matrix that generated the data", () => {
  const result = runComparison({
    n: 4, source: "full", seed: 4242, observations: 16000, mode: "all",
    scale: 0.7, maxRank: 2, restarts: 1, items: ["A", "B", "C", "D"],
  });
  const full = result.recovery.find(entry => entry.label === "Full CDM");
  assert.ok(full.rmse < 0.1, `recovery rmse ${full.rmse}`);
  assert.ok(result.models.find(m => m.kind === "full").test.nll
    < result.models.find(m => m.kind === "mnl").test.nll);
});

test("the fit reaches a likelihood at least as high as the truth's", () => {
  // If a fitted model cannot match the generating matrix on the data it was
  // trained on, the optimiser has stopped early and every recovery number on
  // the page is understating what the estimator can do.
  const data = generateChoices({
    n: 4, source: "lowrank", rank: 2, seed: 7, observations: 8000, mode: "all", scale: 0.9,
  });
  const model = fitModel({
    kind: "full", n: 4, train: data.train, validation: data.validation, seed: 1,
  });
  const fitted = menuNLL(model.matrix, data.train);
  const truth = menuNLL(data.truth.matrix, data.train);
  assert.ok(model.converged, "the optimiser should report convergence");
  assert.ok(fitted <= truth + 1e-6, `fit ${fitted} should not be worse than truth ${truth}`);
});

test("regularisation fades as observations arrive", () => {
  // The ridge penalty is divided by the training size. With a fixed
  // coefficient on the mean likelihood instead, this error sits on a floor
  // that no amount of data clears.
  const errors = [1500, 12000].map((observations) => {
    const data = generateChoices({
      n: 4, source: "full", seed: 19, observations, mode: "all", scale: 0.8,
    });
    const model = fitModel({
      kind: "full", n: 4, train: data.train, validation: data.validation, seed: 2,
    });
    return centeredOffDiagonalRMSE(data.truth.matrix, model.matrix);
  });
  assert.ok(errors[1] < errors[0] / 2, `${errors[0]} then ${errors[1]}`);
});

test("a run repeats exactly for a seed, and the test split is used once", () => {
  const config = {
    n: 4, source: "lowrank", rank: 2, seed: 77, observations: 900, mode: "mixed",
    scale: 0.9, maxRank: 3, restarts: 1, items: ["A", "B", "C", "D"],
  };
  const first = runComparison(config);
  const second = runComparison(config);
  assert.equal(first.selectedRank, second.selectedRank);
  first.models.forEach((model, index) => {
    close(model.validation.nll, second.models[index].validation.nll, 1e-12);
  });
  const scoredRanks = first.models.filter(model => model.kind === "rank" && model.test);
  assert.equal(scoredRanks.length, 1);
  assert.equal(scoredRanks[0].rank, first.selectedRank);
  const selected = first.models.filter(model => model.selected);
  assert.equal(selected.length, 1);
  assert.ok(selected[0].validation.nll
    <= Math.min(...first.models.filter(m => m.kind === "rank").map(m => m.validation.nll)) + 1e-12);
});

test("stored parameter counts match the parameterisation", () => {
  const result = runComparison({
    n: 4, source: "lowrank", rank: 2, seed: 5, observations: 400, mode: "pairs",
    scale: 0.9, maxRank: 2, restarts: 1, items: ["A", "B", "C", "D"],
  });
  const counts = Object.fromEntries(result.models.map(model => [model.label, model.parameterCount]));
  assert.equal(counts["Logit (MNL)"], 4);
  assert.equal(counts["Rank 1 CDM"], 8);
  assert.equal(counts["Rank 2 CDM"], 16);
  assert.equal(counts["Full CDM"], 12);
});

test("the sample-size study holds the truth fixed and grows the training set", () => {
  const result = runScaling({
    n: 3, source: "lowrank", rank: 1, seed: 31, observations: 800, mode: "mixed",
    scale: 0.9, trials: 2, items: ["A", "B", "C"],
  });
  assert.equal(result.points.length, 4);
  const sizes = result.points.map(point => point.size);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b));
  assert.ok(result.points[3].mse < result.points[0].mse,
    `${result.points[3].mse} should be below ${result.points[0].mse}`);
  for (const point of result.points) assert.equal(point.trials.length, 2);
});

test("the worked example matches the numbers written in the notes", async () => {
  const { meanExampleNLL, observedChoice, noteMatrix } = await import("../src/views/example.js");
  close(noteMatrix(1)[0][1], 0.1, 1e-12);
  close(noteMatrix(2)[0][1], 0.11, 1e-12);
  close(noteMatrix(3)[0][1], 0.23, 1e-12);
  close(observedChoice(1, 5).probabilities[1], 0.3535, 1e-4);
  close(observedChoice(2, 5).probabilities[1], 0.3651, 1e-4);
  close(observedChoice(3, 5).probabilities[1], 0.3398, 1e-4);
  close(meanExampleNLL(1), 0.7510, 1e-4);
  close(meanExampleNLL(2), 0.7425, 1e-4);
  close(meanExampleNLL(3), 0.7536, 1e-4);
  assert.ok(meanExampleNLL(2) < meanExampleNLL(1));
  assert.ok(meanExampleNLL(2) < meanExampleNLL(3));
});
