/**
 * Estimating a model from choices.
 *
 * The rows are menus and winners. Target vectors, context vectors and
 * interaction values are *not* in the data; they are what we are trying to
 * recover. The objective is the mean negative log-likelihood of the observed
 * winners with a small ridge penalty, minimised by Adam over full batches.
 *
 * Three estimators share one split, so their numbers are comparable:
 *   mnl      one score per item, no context term
 *   rank r   target and context vectors of length r
 *   full     one free number per ordered pair
 */

import { seededRandom, normal, zeroMatrix } from "./num.js";
import {
  evaluateMatrix, mnlProbabilities, centeredOffDiagonalRMSE, parameterCount, advantageMatrix,
} from "./model.js";
import { hodgeSplit } from "./transitivity.js";
import { generateChoices, splitRows, makeTruth } from "./data.js";

/**
 * Stopping is decided on the *training* objective, which is the quantity the
 * optimiser is actually minimising, and not on the validation split.
 *
 * An earlier version stopped when validation stopped improving. On a split of
 * a few hundred choices the validation curve is flat to within its own noise
 * long before the parameters settle, so that rule halted the optimiser early
 * and left the recovered matrix about three times further from the truth than
 * it needed to be, while the test loss was no better for it. The validation
 * split now does the one job it is good for: choosing between models that have
 * each been fitted properly.
 *
 * Regularisation is therefore explicit and visible, a ridge penalty, instead of
 * arriving by accident through an early halt.
 *
 * That penalty is attached to the *summed* log-likelihood and divided by the
 * training size, which is the only scaling under which it fades as data
 * arrives. A fixed coefficient on the mean log-likelihood - the obvious thing
 * to write, and what this file did first - keeps the same grip on the estimate
 * no matter how many choices are observed, and leaves parameter recovery
 * sitting on a bias floor that more data cannot clear.
 */
export const SETTINGS = {
  epochs: 1500,
  checkEvery: 5,
  patienceChecks: 3,
  minEpochs: 40,
  // A standard-normal prior on each stored parameter.
  priorPrecision: 1,
  learningRate: { lowrank: 0.045, other: 0.07 },
  improvement: 1e-7,
  initialScale: 0.16,
  // Beyond this, the likelihood is being maximised by running off to infinity.
  divergenceBound: 14,
};

function initialise(kind, n, rank, seed) {
  const size = kind === "mnl" ? n : kind === "full" ? n * n : 2 * n * rank;
  const parameters = new Float64Array(size);
  if (kind === "rank") {
    const random = seededRandom(seed);
    for (let index = 0; index < size; index += 1) {
      parameters[index] = SETTINGS.initialScale * normal(random);
    }
  }
  return parameters;
}

/** Scores of the items in one menu, for whichever parameterisation is in use. */
function menuScores(parameters, kind, n, rank, menu) {
  if (kind === "mnl") return menu.map(x => parameters[x]);
  if (kind === "full") {
    return menu.map(x => {
      let score = 0;
      for (const z of menu) if (z !== x) score += parameters[x * n + z];
      return score;
    });
  }
  const contextOffset = n * rank;
  return menu.map(x => {
    let score = 0;
    for (const z of menu) {
      if (z === x) continue;
      for (let k = 0; k < rank; k += 1) {
        score += parameters[x * rank + k] * parameters[contextOffset + z * rank + k];
      }
    }
    return score;
  });
}

function probabilitiesOf(scores) {
  const top = Math.max(...scores);
  const weights = scores.map(value => Math.exp(value - top));
  const total = weights.reduce((sum, value) => sum + value, 0);
  return weights.map(value => value / total);
}

function meanNLL(parameters, kind, n, rank, rows) {
  if (rows.length === 0) return { nll: NaN, accuracy: NaN };
  let total = 0;
  let correct = 0;
  for (const { menu, chosen } of rows) {
    const probabilities = probabilitiesOf(menuScores(parameters, kind, n, rank, menu));
    const position = menu.indexOf(chosen);
    total -= Math.log(Math.max(probabilities[position], 1e-12));
    let best = 0;
    for (let k = 1; k < menu.length; k += 1) if (probabilities[k] > probabilities[best]) best = k;
    if (menu[best] === chosen) correct += 1;
  }
  return { nll: total / rows.length, accuracy: correct / rows.length };
}

/**
 * Gradient of the penalised objective. One observed choice sends a residual
 * p(x|S) - 1{x = winner} into every available item, which for the low-rank
 * model reaches the target vector of x and the context vectors of all the
 * other items in the menu.
 */
function gradient(parameters, kind, n, rank, rows, regularization) {
  const grad = new Float64Array(parameters.length);
  const weight = 1 / rows.length;
  const contextOffset = n * rank;
  for (const { menu, chosen } of rows) {
    const probabilities = probabilitiesOf(menuScores(parameters, kind, n, rank, menu));
    const residuals = menu.map((item, k) => (probabilities[k] - (item === chosen ? 1 : 0)) * weight);
    if (kind === "mnl") {
      menu.forEach((x, k) => { grad[x] += residuals[k]; });
      continue;
    }
    if (kind === "full") {
      menu.forEach((x, k) => {
        for (const z of menu) if (z !== x) grad[x * n + z] += residuals[k];
      });
      continue;
    }
    menu.forEach((x, k) => {
      const residual = residuals[k];
      for (const z of menu) {
        if (z === x) continue;
        for (let c = 0; c < rank; c += 1) {
          grad[x * rank + c] += residual * parameters[contextOffset + z * rank + c];
          grad[contextOffset + z * rank + c] += residual * parameters[x * rank + c];
        }
      }
    });
  }
  for (let index = 0; index < grad.length; index += 1) {
    grad[index] += regularization * parameters[index];
  }
  if (kind === "full") {
    for (let x = 0; x < n; x += 1) grad[x * n + x] = 0;
  }
  return grad;
}

/** The interaction matrix a fitted model implies; null for the logit. */
export function modelMatrix(model, n) {
  if (model.kind === "mnl") return null;
  const matrix = zeroMatrix(n);
  if (model.kind === "full") {
    for (let x = 0; x < n; x += 1) {
      for (let z = 0; z < n; z += 1) if (x !== z) matrix[x][z] = model.parameters[x * n + z];
    }
    return matrix;
  }
  const contextOffset = n * model.rank;
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) {
      if (x === z) continue;
      let value = 0;
      for (let k = 0; k < model.rank; k += 1) {
        value += model.parameters[x * model.rank + k] * model.parameters[contextOffset + z * model.rank + k];
      }
      matrix[x][z] = value;
    }
  }
  return matrix;
}

/** The penalised objective the optimiser descends. */
function objective(parameters, kind, n, rank, rows, regularization) {
  let penalty = 0;
  for (const value of parameters) penalty += value * value;
  return meanNLL(parameters, kind, n, rank, rows).nll + (regularization / 2) * penalty;
}

export function fitModel({ kind, rank = 1, n, train, validation, seed, restart = 0 }) {
  const parameters = initialise(kind, n, rank, seed + 1000 * restart + 7);
  const regularization = SETTINGS.priorPrecision / Math.max(1, train.length);
  const first = new Float64Array(parameters.length);
  const second = new Float64Array(parameters.length);
  const step = kind === "rank" ? SETTINGS.learningRate.lowrank : SETTINGS.learningRate.other;
  let previous = Infinity;
  let flatChecks = 0;
  let epochs = 0;
  let converged = false;
  for (let epoch = 1; epoch <= SETTINGS.epochs; epoch += 1) {
    epochs = epoch;
    const grad = gradient(parameters, kind, n, rank, train, regularization);
    for (let index = 0; index < parameters.length; index += 1) {
      first[index] = 0.9 * first[index] + 0.1 * grad[index];
      second[index] = 0.999 * second[index] + 0.001 * grad[index] * grad[index];
      const mHat = first[index] / (1 - 0.9 ** epoch);
      const vHat = second[index] / (1 - 0.999 ** epoch);
      parameters[index] -= (step * mHat) / (Math.sqrt(vHat) + 1e-8);
    }
    if (kind === "full") for (let x = 0; x < n; x += 1) parameters[x * n + x] = 0;
    if (epoch % SETTINGS.checkEvery !== 0) continue;
    const value = objective(parameters, kind, n, rank, train, regularization);
    const improvement = previous - value;
    previous = value;
    if (epoch < SETTINGS.minEpochs) continue;
    if (improvement < SETTINGS.improvement * Math.max(1, Math.abs(value))) {
      flatChecks += 1;
      if (flatChecks >= SETTINGS.patienceChecks) {
        converged = true;
        break;
      }
    } else {
      flatChecks = 0;
    }
  }
  const model = {
    kind,
    rank: kind === "rank" ? rank : null,
    parameters,
    epochs,
    converged,
    restart,
    parameterCount: parameterCount(kind === "rank" ? "rank" : kind, n, rank),
    // A likelihood with no finite maximum shows up as parameters walking off;
    // the lab says so rather than printing the last values it happened to reach.
    unbounded: Math.max(...Array.from(parameters, Math.abs)) > SETTINGS.divergenceBound,
    train: meanNLL(parameters, kind, n, rank, train),
    validation: meanNLL(parameters, kind, n, rank, validation),
  };
  model.matrix = modelMatrix(model, n);
  model.cyclicity = model.matrix ? hodgeSplit(advantageMatrix(model.matrix)).cyclicity : 0;
  return model;
}

export function scoreOnTest(model, n, test) {
  return meanNLL(model.parameters, model.kind, n, model.rank ?? 1, test);
}

const label = (model) => (model.kind === "mnl" ? "Logit (MNL)"
  : model.kind === "full" ? "Full CDM" : `Rank ${model.rank} CDM`);

/**
 * One run: shared split, every estimator fitted on it, the rank chosen on the
 * validation split, and only then the held-out test split touched.
 */
export function runComparison(config, report = () => {}) {
  const { n, restarts = 2 } = config;
  const data = config.uploaded
    ? { ...splitRows(config.uploaded.rows, config.seed), truth: null, rows: config.uploaded.rows }
    : generateChoices(config);
  const { train, validation, test } = data;
  const maxRank = Math.min(config.maxRank ?? 4, n - 1);
  const totalJobs = 2 + maxRank * restarts;
  let done = 0;
  const tick = () => { done += 1; report(done / totalJobs); };

  const mnl = fitModel({ kind: "mnl", n, train, validation, seed: config.seed });
  tick();
  const full = fitModel({ kind: "full", n, train, validation, seed: config.seed });
  tick();
  const byRank = [];
  for (let rank = 1; rank <= maxRank; rank += 1) {
    let bestOfRank = null;
    for (let restart = 0; restart < restarts; restart += 1) {
      const candidate = fitModel({
        kind: "rank", rank, n, train, validation,
        seed: config.seed + 10000 + 100 * rank, restart,
      });
      if (!bestOfRank || candidate.validation.nll < bestOfRank.validation.nll) bestOfRank = candidate;
      tick();
    }
    byRank.push(bestOfRank);
  }
  const selected = byRank.reduce((best, model) =>
    (!best || model.validation.nll < best.validation.nll ? model : best), null);

  const models = [mnl, ...byRank, full];
  for (const model of models) {
    model.label = label(model);
    model.selected = model === selected;
    model.test = (model === selected || model.kind !== "rank") ? scoreOnTest(model, n, test) : null;
  }

  const truthMatrix = data.truth && data.truth.kind === "cdm" ? data.truth.matrix : null;
  const recovery = truthMatrix
    ? models.map(model => ({
      label: model.label,
      rmse: model.matrix ? centeredOffDiagonalRMSE(truthMatrix, model.matrix) : null,
      cyclicity: model.cyclicity,
    }))
    : null;

  return {
    task: "comparison",
    config: { ...config, uploaded: undefined },
    items: config.items,
    counts: { train: train.length, validation: validation.length, test: test.length },
    preview: data.preview,
    truth: data.truth
      ? {
        kind: data.truth.kind,
        matrix: truthMatrix,
        utilities: data.truth.utilities ?? null,
        rank: data.truth.rank,
        cyclicity: truthMatrix ? hodgeSplit(advantageMatrix(truthMatrix)).cyclicity : 0,
      }
      : null,
    models: models.map(({ parameters, ...rest }) => ({ ...rest, parameters: Array.from(parameters) })),
    selectedRank: selected ? selected.rank : null,
    recovery,
    menuSizes: countMenuSizes(data.rows ?? []),
  };
}

function countMenuSizes(rows) {
  const sizes = new Map();
  for (const row of rows) sizes.set(row.menu.length, (sizes.get(row.menu.length) ?? 0) + 1);
  return [...sizes.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * A small exploratory study: hold the true matrix fixed, grow the training
 * sample, and watch the centred parameter error. Three trials at four sizes
 * in a browser is an illustration of a trend, not evidence of a rate.
 */
export function runScaling(config, report = () => {}) {
  const { n, seed, mode, scale, source, rank, trials = 3 } = config;
  const truth = makeTruth({ n, source, rank, seed, scale });
  if (truth.kind !== "cdm") throw new Error("The scaling study needs a CDM truth.");
  const sizes = [config.observations / 8, config.observations / 4, config.observations / 2, config.observations]
    .map(size => Math.max(60, Math.round(size)));
  const points = [];
  let done = 0;
  const total = sizes.length * trials;
  for (const size of sizes) {
    const errors = [];
    for (let trial = 0; trial < trials; trial += 1) {
      const data = generateChoices({
        n, source, rank, mode, scale,
        seed: seed + 977 * trial + size,
        truthSeed: seed,
        observations: Math.round(size / 0.7),
      });
      const model = fitModel({
        kind: "full", n, train: data.train, validation: data.validation, seed: seed + trial,
      });
      errors.push(centeredOffDiagonalRMSE(truth.matrix, model.matrix) ** 2);
      done += 1;
      report(done / total);
    }
    const average = errors.reduce((sum, value) => sum + value, 0) / errors.length;
    const spread = errors.length > 1
      ? Math.sqrt(errors.reduce((sum, value) => sum + (value - average) ** 2, 0)
        / (errors.length - 1) / errors.length)
      : 0;
    points.push({ size, mse: average, standardError: spread, trials: errors.slice() });
  }
  return {
    task: "scaling",
    config: { ...config, uploaded: undefined },
    items: config.items,
    truth: { matrix: truth.matrix, kind: truth.kind, rank: truth.rank },
    points,
  };
}

export { evaluateMatrix, mnlProbabilities };
