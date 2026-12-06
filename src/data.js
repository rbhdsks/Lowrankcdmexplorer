/**
 * Where the observations come from: a simulated world, or a file.
 *
 * The lab keeps four things visually and structurally apart, because running
 * them together is the usual way of fooling yourself:
 *
 *   truth   the interaction matrix we invent; never visible in a real problem
 *   design  which menus get offered, and how many times
 *   data    the winners actually drawn
 *   fit     what an estimator recovers from the data alone
 */

import { seededRandom, normal } from "./num.js";
import { interactionFromFactors, menuProbabilities, mnlProbabilities } from "./model.js";

export const MENU_MODES = [
  { id: "pairs", name: "Pairs only", note: "Two items per menu. Sees only the advantage matrix." },
  { id: "mixed", name: "Pairs and triples", note: "Half of the menus hold two items, half three." },
  { id: "all", name: "Any subset", note: "Every menu size from two up to all items." },
];

export function sampleMenu(n, mode, random) {
  const items = Array.from({ length: n }, (_, index) => index);
  const draw = (size) => {
    const pool = items.slice();
    const menu = [];
    for (let k = 0; k < size; k += 1) {
      menu.push(...pool.splice(Math.floor(random() * pool.length), 1));
    }
    return menu.sort((a, b) => a - b);
  };
  if (mode === "pairs") return draw(2);
  if (mode === "mixed") return draw(random() < 0.5 ? 2 : Math.min(3, n));
  return draw(2 + Math.floor(random() * (n - 1)));
}

/** A simulated world. `source` decides which model generated it. */
export function makeTruth({ n, source, rank = 2, seed, scale = 0.9 }) {
  const random = seededRandom(seed * 31 + 17);
  if (source === "mnl") {
    const raw = Array.from({ length: n }, () => scale * normal(random));
    const average = raw.reduce((sum, value) => sum + value, 0) / n;
    return { kind: "mnl", utilities: raw.map(value => value - average), matrix: null, rank: null };
  }
  if (source === "lowrank") {
    const factor = () => Array.from({ length: n }, () =>
      Array.from({ length: rank }, () => scale * normal(random)));
    const target = factor();
    const context = factor();
    return { kind: "cdm", matrix: interactionFromFactors(target, context), target, context, rank };
  }
  const matrix = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) if (x !== z) matrix[x][z] = scale * normal(random);
  }
  return { kind: "cdm", matrix, rank: null };
}

export function truthProbabilities(truth, menu) {
  return truth.kind === "mnl"
    ? mnlProbabilities(truth.utilities, menu)
    : menuProbabilities(truth.matrix, menu);
}

function drawWinner(probabilities, menu, random) {
  const roll = random();
  let cumulative = 0;
  for (let k = 0; k < menu.length; k += 1) {
    cumulative += probabilities[k];
    if (roll <= cumulative) return menu[k];
  }
  return menu[menu.length - 1];
}

/** Shuffle with a seeded Fisher-Yates, then cut 70 / 15 / 15. */
export function splitRows(rows, seed) {
  const random = seededRandom(seed * 7 + 3);
  const shuffled = rows.slice();
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  const trainEnd = Math.floor(shuffled.length * 0.7);
  const validationEnd = Math.floor(shuffled.length * 0.85);
  return {
    train: shuffled.slice(0, trainEnd),
    validation: shuffled.slice(trainEnd, validationEnd),
    test: shuffled.slice(validationEnd),
    preview: shuffled.slice(0, 5),
  };
}

export function generateChoices({ n, source, rank, seed, observations, mode, scale, truthSeed }) {
  const truth = makeTruth({ n, source, rank, seed: truthSeed ?? seed, scale });
  const random = seededRandom(seed);
  const rows = [];
  for (let index = 0; index < observations; index += 1) {
    const menu = sampleMenu(n, mode, random);
    const probabilities = truthProbabilities(truth, menu);
    rows.push({ menu, chosen: drawWinner(probabilities, menu, random) });
  }
  return { truth, rows, ...splitRows(rows, seed) };
}

export const UPLOAD_LIMITS = {
  minRows: 60,
  maxRows: 20000,
  minItems: 3,
  maxItems: 10,
  maxBytes: 2 * 1024 * 1024,
  maxLabel: 40,
};

const LABEL = /^[\p{L}\p{N} _.\-]{1,40}$/u;

/**
 * A deliberately strict parser for `menu,chosen` rows, items separated by `|`.
 * It refuses rather than guesses: a file that does not fit this shape is a
 * file whose meaning the lab cannot be sure of.
 */
export function parseChoiceCSV(text) {
  const lines = text.replace(/\r/g, "").split("\n").map(line => line.trim()).filter(Boolean);
  if (lines.length === 0) throw new Error("The file is empty.");
  const header = lines[0].toLowerCase().replace(/\s+/g, "");
  if (header !== "menu,chosen") {
    throw new Error("The first line must be exactly `menu,chosen`.");
  }
  const labels = new Set();
  const parsed = [];
  for (let index = 1; index < lines.length; index += 1) {
    const parts = lines[index].split(",");
    if (parts.length !== 2) {
      throw new Error(`Line ${index + 1} has ${parts.length} fields; two are required.`);
    }
    const menu = parts[0].split("|").map(item => item.trim()).filter(Boolean);
    const chosen = parts[1].trim();
    if (menu.length < 2) throw new Error(`Line ${index + 1}: a menu needs at least two items.`);
    if (new Set(menu).size !== menu.length) {
      throw new Error(`Line ${index + 1}: the menu repeats an item.`);
    }
    if (!menu.includes(chosen)) {
      throw new Error(`Line ${index + 1}: the chosen item is not in its own menu.`);
    }
    for (const item of [...menu, chosen]) {
      if (!LABEL.test(item)) throw new Error(`Line ${index + 1}: "${item}" is not a usable label.`);
      labels.add(item);
    }
    parsed.push({ menu, chosen });
  }
  if (parsed.length < UPLOAD_LIMITS.minRows) {
    throw new Error(`${parsed.length} observations; at least ${UPLOAD_LIMITS.minRows} are needed.`);
  }
  if (parsed.length > UPLOAD_LIMITS.maxRows) {
    throw new Error(`${parsed.length} observations; the limit is ${UPLOAD_LIMITS.maxRows}.`);
  }
  const names = [...labels].sort((a, b) => a.localeCompare(b));
  if (names.length < UPLOAD_LIMITS.minItems || names.length > UPLOAD_LIMITS.maxItems) {
    throw new Error(`${names.length} distinct items; between ${UPLOAD_LIMITS.minItems} and ${UPLOAD_LIMITS.maxItems} are supported.`);
  }
  const index = new Map(names.map((name, position) => [name, position]));
  const rows = parsed.map(row => ({
    menu: row.menu.map(item => index.get(item)).sort((a, b) => a - b),
    chosen: index.get(row.chosen),
  }));
  const sizes = new Map();
  for (const row of rows) sizes.set(row.menu.length, (sizes.get(row.menu.length) ?? 0) + 1);
  return {
    labels: names,
    rows,
    menuSizes: [...sizes.entries()].sort((a, b) => a[0] - b[0]),
  };
}
