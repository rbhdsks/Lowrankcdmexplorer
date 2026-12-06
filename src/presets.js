/**
 * Named starting points. Each one isolates a property, so a reader can see
 * which part of the model is responsible for which behaviour.
 */

import { zeroMatrix } from "./num.js";
import { interactionFromFactors } from "./model.js";

/**
 * Build U from a Bradley-Terry potential and a symmetric similarity matrix:
 *
 *     U[x][z] = (theta_x - theta_z)/2 + S[x][z]
 *
 * The advantage matrix is then exactly theta_x - theta_z, so pairs follow
 * Bradley-Terry whatever S contains, while S alone drives what happens in
 * larger menus. It is the cleanest way to show that a broken independence
 * axiom and an intransitive ranking are two different things.
 */
export function fromPotentialAndSimilarity(potential, similarity) {
  const n = potential.length;
  const matrix = zeroMatrix(n);
  for (let x = 0; x < n; x += 1) {
    for (let z = 0; z < n; z += 1) {
      if (x === z) continue;
      matrix[x][z] = (potential[x] - potential[z]) / 2 + (similarity?.[x]?.[z] ?? 0);
    }
  }
  return matrix;
}

/** A symmetric matrix with one suppressed pair, the rest left at zero. */
function similarPair(n, a, b, strength) {
  const matrix = zeroMatrix(n);
  matrix[a][b] = strength;
  matrix[b][a] = strength;
  return matrix;
}

export const PRESETS = [
  {
    id: "cycle",
    name: "Rock, paper, scissors",
    items: ["Rock", "Paper", "Scissors"],
    blurb: "Rank one is already enough to break transitivity: three items placed around the origin of the target-context plane beat each other in a loop.",
    reading: "Every pair has a clear winner, yet no item is best. The cyclic share of the pairwise structure is total, and no ranking exists to be recovered.",
    build: () => interactionFromFactors([[1.1], [0], [-1.1]], [[0], [1.1], [-1.1]]),
  },
  {
    id: "ranking",
    name: "A plain ranking",
    items: ["Chai", "Coffee", "Juice", "Lassi"],
    blurb: "Every column of the matrix holds one number, so the context an item provides does not depend on who it is competing with.",
    reading: "This is the independence axiom holding exactly: the model collapses to a multinomial logit, the pairwise part is a pure gradient, and all three transitivity conditions hold.",
    build: () => {
      const g = [-0.9, -0.35, 0.25, 0.7];
      const matrix = zeroMatrix(4);
      for (let x = 0; x < 4; x += 1) {
        for (let z = 0; z < 4; z += 1) if (x !== z) matrix[x][z] = g[z];
      }
      return matrix;
    },
  },
  {
    id: "decoy",
    name: "A similar rival",
    items: ["Chai", "Masala chai", "Coffee", "Juice"],
    blurb: "Chai and masala chai suppress each other and nobody else. The pairwise contests are still Bradley-Terry, exactly.",
    reading: "Pairs are perfectly transitive and the cyclic share is zero, yet adding masala chai to a menu costs chai far more than it costs coffee. A broken independence axiom is not an intransitive one.",
    build: () => fromPotentialAndSimilarity(
      [0.55, 0.45, 0.2, -1.2],
      similarPair(4, 0, 1, -1.05),
    ),
  },
  {
    id: "mixed",
    name: "Ranking plus a loop",
    items: ["Alpha", "Beta", "Gamma", "Delta"],
    blurb: "A clear favourite sits on top of a three-way loop among the rest, which is what fitted models on real comparison data tend to look like.",
    reading: "The Hodge split separates the two: the gradient part recovers the ranking, and the cyclic part is the loop that the ranking cannot hold.",
    build: () => {
      const potential = [1.5, 0.1, 0, -0.1];
      const base = fromPotentialAndSimilarity(potential, null);
      const wedge = interactionFromFactors(
        [[0], [0.95], [0], [-0.95]],
        [[0], [0], [0.95], [-0.95]],
      );
      return base.map((row, x) => row.map((value, z) => (x === z ? 0 : value + wedge[x][z] / 2)));
    },
  },
  {
    id: "notes",
    name: "Chai, coffee, juice",
    items: ["Chai", "Coffee", "Juice"],
    blurb: "The hand-worked example from the project notes, carried over at rank two so the arithmetic in the worked-example view matches this matrix.",
    reading: "Small numbers, so every quantity on this page can be checked by hand against the worked example.",
    build: () => interactionFromFactors(
      [[0.2, 0.1], [0.4, 0.2], [0.1, 0.3]],
      [[0.3, 0.2], [0.5, 0.1], [0.2, 0.4]],
    ),
  },
];

export function presetById(id) {
  return PRESETS.find(preset => preset.id === id) ?? PRESETS[0];
}
