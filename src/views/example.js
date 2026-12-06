/**
 * The worked example, from the project's own handwritten notes.
 *
 * Nothing here is fitted. The factor values are the illustrative starting
 * numbers from the notes, carried over so that every quantity on the page can
 * be checked with a pen.
 */

import { el, figure, matrixGrid, groupedBars, dataTable, statTile } from "../chart.js";
import { palette } from "../palette.js";
import { fmt } from "../num.js";
import { menuScores, menuProbabilities, factorProduct } from "../model.js";
import { interactionFromFactors } from "../model.js";

export const NOTE_ITEMS = ["Chai", "Coffee", "Juice"];
export const NOTE_CODES = ["A", "B", "J"];

export const NOTE_OBSERVATIONS = [
  { menu: [0, 1], chosen: 0 },
  { menu: [0, 1], chosen: 0 },
  { menu: [0, 1], chosen: 1 },
  { menu: [0, 2], chosen: 2 },
  { menu: [1, 2], chosen: 1 },
  { menu: [0, 1, 2], chosen: 1 },
];

export const NOTE_FACTORS = {
  1: { target: [[0.2], [0.4], [0.1]], context: [[0.3], [0.5], [0.2]] },
  2: { target: [[0.2, 0.1], [0.4, 0.2], [0.1, 0.3]], context: [[0.3, 0.2], [0.5, 0.1], [0.2, 0.4]] },
  3: {
    target: [[0.2, 0.1, 0.3], [0.4, 0.2, 0.1], [0.1, 0.3, 0.2]],
    context: [[0.3, 0.2, 0.1], [0.5, 0.1, 0.4], [0.2, 0.4, 0.2]],
  },
};

export function noteMatrix(rank) {
  const factors = NOTE_FACTORS[rank];
  return interactionFromFactors(factors.target, factors.context);
}

export function observedChoice(rank, index) {
  const observation = NOTE_OBSERVATIONS[index];
  const matrix = noteMatrix(rank);
  const scores = menuScores(matrix, observation.menu);
  const probabilities = menuProbabilities(matrix, observation.menu);
  const chosen = probabilities[observation.menu.indexOf(observation.chosen)];
  return { observation, matrix, scores, probabilities, chosen, nll: -Math.log(chosen) };
}

export function meanExampleNLL(rank) {
  return NOTE_OBSERVATIONS.reduce((sum, _, index) =>
    sum + observedChoice(rank, index).nll, 0) / NOTE_OBSERVATIONS.length;
}

export function renderExample(state, actions) {
  const tones = palette();
  const rank = state.exampleRank;
  const index = state.exampleObservation;
  const factors = NOTE_FACTORS[rank];
  const step = observedChoice(rank, index);
  const codes = step.observation.menu.map(item => NOTE_CODES[item]);

  const rankChips = el("div", { class: "chips tight" }, [1, 2, 3].map(value => el("button", {
    type: "button", class: `chip${value === rank ? " selected" : ""}`,
    "aria-pressed": String(value === rank), text: `r = ${value}`,
    onclick: () => actions.setExampleRank(value),
  })));

  const observationChips = el("div", { class: "chips tight" }, NOTE_OBSERVATIONS.map((row, position) =>
    el("button", {
      type: "button", class: `chip${position === index ? " selected" : ""}`,
      "aria-pressed": String(position === index),
      text: `${position + 1}. ${row.menu.map(item => NOTE_CODES[item]).join("+")} → ${NOTE_CODES[row.chosen]}`,
      "aria-label": `Observation ${position + 1}: ${row.menu.map(item => NOTE_ITEMS[item]).join(", ")}, chose ${NOTE_ITEMS[row.chosen]}`,
      onclick: () => actions.setExampleObservation(position),
    })));

  const factorTable = dataTable(
    ["item", "target t", "context c"],
    NOTE_ITEMS.map((item, position) => [
      `${item} (${NOTE_CODES[position]})`,
      `(${factors.target[position].map(value => fmt(value, 1)).join(", ")})`,
      `(${factors.context[position].map(value => fmt(value, 1)).join(", ")})`,
    ]),
  );

  const nllRows = [1, 2, 3].map(value => [
    `r = ${value}`,
    fmt(noteMatrix(value)[0][1], 3),
    fmt(observedChoice(value, 5).probabilities[1], 4),
    fmt(meanExampleNLL(value), 4),
  ]);

  return el("section", { class: "view", id: "view-example" }, [
    el("header", { class: "view-head" }, [
      el("h2", { text: "Worked example" }),
      el("p", {
        class: "lede",
        text: "Three drinks, six choices, and small enough numbers that the whole pipeline fits on "
          + "one page: factor values, then an interaction, then a score, then a probability, then a "
          + "log-likelihood.",
      }),
    ]),
    el("div", { class: "panel" }, [
      el("p", { class: "panel-title", text: "Rank" }),
      rankChips,
      el("p", { class: "panel-title spaced", text: "Observation" }),
      observationChips,
    ]),
    el("div", { class: "steps" }, [
      el("div", { class: "step" }, [
        el("p", { class: "step-number", text: "1" }),
        el("div", {}, [
          el("h4", { text: "The factor values" }),
          el("p", { class: "prose", text: "Illustrative starting values from the notes, not fitted to the six choices below." }),
          factorTable,
        ]),
      ]),
      el("div", { class: "step" }, [
        el("p", { class: "step-number", text: "2" }),
        el("div", {}, [
          el("h4", { html: "Every interaction, by dot product" }),
          el("p", {
            class: "formula",
            html: `U[A][B] = ${factors.target[0].map((value, k) =>
              `${fmt(value, 1)}&thinsp;&times;&thinsp;${fmt(factors.context[1][k], 1)}`).join(" + ")}`
              + ` = <strong>${fmt(noteMatrix(rank)[0][1], 3)}</strong>`,
          }),
          matrixGrid({
            matrix: factorProduct(factors.target, factors.context),
            rowLabels: NOTE_ITEMS, digits: 3, diagonal: "·",
            caption: `T Cᵀ at rank ${rank}`,
          }),
        ]),
      ]),
      el("div", { class: "step" }, [
        el("p", { class: "step-number", text: "3" }),
        el("div", {}, [
          el("h4", { html: `The menu ${codes.join(" + ")}, where ${NOTE_ITEMS[step.observation.chosen]} was chosen` }),
          el("p", {
            class: "formula",
            html: step.observation.menu.map((x, position) =>
              `s(${NOTE_CODES[x]}) = ${step.observation.menu
                .filter(z => z !== x)
                .map(z => `U[${NOTE_CODES[x]}][${NOTE_CODES[z]}]`).join(" + ")}`
              + ` = ${fmt(step.scores[position], 3)}`).join("<br>"),
          }),
          figure({
            body: groupedBars({
              categories: step.observation.menu.map(item => NOTE_ITEMS[item]),
              series: [{
                label: "probability",
                color: tones.series.target,
                values: step.probabilities,
                labelled: true,
                selected: step.observation.menu.map(item => item === step.observation.chosen),
              }],
              height: 210,
              formatter: value => fmt(value, 4),
              valueLabel: "P(item | menu)",
            }),
            note: `The chosen item, ${NOTE_ITEMS[step.observation.chosen]}, was given probability `
              + `<strong>${fmt(step.chosen, 4)}</strong>, so this observation contributes `
              + `&minus;log(${fmt(step.chosen, 4)}) = <strong>${fmt(step.nll, 4)}</strong> to the loss.`,
          }),
        ]),
      ]),
      el("div", { class: "step" }, [
        el("p", { class: "step-number", text: "4" }),
        el("div", {}, [
          el("h4", { text: "All six choices, at each rank" }),
          dataTable(["rank", "U[A][B]", "P(Coffee | A+B+J)", "mean NLL over the six"], nllRows),
          el("p", {
            class: "figure-note",
            html: "Rank two happens to score best <em>for these hand-chosen starting values</em>. "
              + "That is arithmetic, not a model comparison: nothing here was optimised, the six "
              + "choices are a toy, and with three items rank two is a transparent example rather "
              + "than a saving in parameters. The <a href=\"#recovery\">Recovery</a> view does the "
              + "comparison properly, with a validation split.",
          }),
        ]),
      ]),
    ]),
    el("div", { class: "tiles" }, [
      statTile({
        label: "Mean NLL at this rank",
        value: fmt(meanExampleNLL(rank), 4),
        note: "over the six observations",
      }),
      statTile({
        label: "A uniform guess would give",
        value: fmt(NOTE_OBSERVATIONS.reduce((sum, row) =>
          sum + Math.log(row.menu.length), 0) / NOTE_OBSERVATIONS.length, 4),
        note: "the loss of knowing nothing at all",
      }),
    ]),
    el("p", {
      class: "prose",
      html: "Load this same example as a live matrix with the <strong>Chai, coffee, juice</strong> "
        + "preset in the <a href=\"#model\">Model</a> view, and its pairwise behaviour is waiting in "
        + "<a href=\"#transitivity\">Transitivity</a>.",
    }),
  ]);
}
