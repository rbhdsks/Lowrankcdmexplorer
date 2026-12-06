/**
 * The model workbench: build an interaction matrix, then ask how small a rank
 * can hold it.
 */

import { el, figure, matrixGrid, groupedBars, statTile, coordinateBars, dataTable, legendRow, withTip } from "../chart.js";
import { palette } from "../palette.js";
import { fmt, fmtSigned, frobenius } from "../num.js";
import { advantageMatrix, symmetricPart, iiaDeviation, factorProduct } from "../model.js";
import { hodgeSplit } from "../transitivity.js";
import { factorAtAllRanks, cellBreakdown } from "../factorize.js";
import { PRESETS } from "../presets.js";

export function renderModel(state, actions) {
  const tones = palette();
  const { matrix, items, rank, selectedCell } = state;
  const n = items.length;
  const fits = factorAtAllRanks(matrix, { maxRank: n - 1 });
  const active = fits[Math.min(rank, fits.length) - 1] ?? fits[0];
  const advantage = advantageMatrix(matrix);
  const split = hodgeSplit(advantage);
  const skewEnergy = frobenius(advantage) ** 2 / 2;
  const symmetricEnergy = frobenius(symmetricPart(matrix)) ** 2;
  const iia = iiaDeviation(matrix);
  const cell = selectedCell && selectedCell.x !== selectedCell.z
    ? selectedCell
    : { x: 0, z: Math.min(1, n - 1) };

  const presetChips = el("div", { class: "chips" }, PRESETS.map(preset => el("button", {
    type: "button",
    class: `chip${state.presetId === preset.id ? " selected" : ""}`,
    "aria-pressed": String(state.presetId === preset.id),
    text: preset.name,
    onclick: () => actions.loadPreset(preset.id),
  })));

  const sizeControls = el("div", { class: "inline-controls" }, [
    el("button", {
      type: "button", class: "ghost-button", text: "Add an item",
      disabled: n >= 8, onclick: actions.addItem,
    }),
    el("button", {
      type: "button", class: "ghost-button", text: "Remove the last item",
      disabled: n <= 3, onclick: actions.removeItem,
    }),
    el("button", { type: "button", class: "ghost-button", text: "Clear to zero", onclick: actions.clearMatrix }),
  ]);

  const preset = PRESETS.find(entry => entry.id === state.presetId);

  const editor = figure({
    title: "The interaction matrix U",
    body: matrixGrid({
      matrix, rowLabels: items, editable: true,
      onEdit: actions.editCell,
      onSelect: (x, z) => actions.selectCell(x, z),
      selected: cell,
      caption: "U[x][z] is the effect of context item z on target item x",
    }),
    note: "Read a row as <em>one target item, seen next to each possible rival</em>. "
      + "The direction matters: U[chai][coffee] is not U[coffee][chai]. The diagonal is "
      + "struck out because an item is never its own context, and the model skips it.",
    numbers: dataTable(
      ["target \\ context", ...items],
      matrix.map((row, x) => [items[x], ...row.map((value, z) => (x === z ? "—" : fmt(value, 3)))]),
    ),
  });

  const tiles = el("div", { class: "tiles" }, [
    statTile({
      label: "Pairwise part (skew)",
      value: `${fmt(100 * skewEnergy / Math.max(1e-12, skewEnergy + symmetricEnergy), 0)}%`,
      note: "of the matrix energy. Only this part can be seen in a two-item menu.",
    }),
    statTile({
      label: "Cyclic share",
      value: `${fmt(100 * split.cyclicity, 1)}%`,
      note: split.cyclicity < 1e-6
        ? "No cycles: pairs follow Bradley&#8211;Terry exactly."
        : "of the pairwise structure that no ranking can hold.",
      tone: split.cyclicity > 0.02 ? "alert" : "ok",
    }),
    statTile({
      label: "Worst context swing",
      value: fmt(iia.worst, 2),
      note: iia.worst < 1e-6
        ? "Every column is constant, so the independence axiom holds exactly."
        : iia.pair
          ? `Adding <strong>${items[iia.pair.context]}</strong> moves the odds of `
            + `${items[iia.pair.target]} against ${items[iia.pair.rival]} by `
            + `&times;${fmt(Math.exp(iia.pair.shift), 2)}.`
          : "",
      tone: iia.worst > 0.02 ? "warn" : "ok",
    }),
  ]);

  const rankButtons = el("div", { class: "chips tight" }, fits.map(entry => el("button", {
    type: "button",
    class: `chip${entry.rank === active.rank ? " selected" : ""}`,
    "aria-pressed": String(entry.rank === active.rank),
    text: `r = ${entry.rank}`,
    onclick: () => actions.setRank(entry.rank),
  })));

  const factorTable = el("table", { class: "data-table factors" }, [
    el("thead", {}, el("tr", {}, [
      el("th", { scope: "col", text: "Item" }),
      el("th", { scope: "col", class: "target-key", text: "target vector t" }),
      el("th", { scope: "col", text: "" }),
      el("th", { scope: "col", class: "context-key", text: "context vector c" }),
      el("th", { scope: "col", text: "" }),
    ])),
    el("tbody", {}, items.map((item, index) => {
      const bound = Math.max(0.05, ...active.target.flat().map(Math.abs), ...active.context.flat().map(Math.abs));
      return el("tr", {}, [
        el("th", { scope: "row", text: item }),
        el("td", { class: "mono", text: `(${active.target[index].map(v => fmt(v, 2)).join(", ")})` }),
        el("td", {}, coordinateBars({ values: active.target[index], bound, color: tones.series.target })),
        el("td", { class: "mono", text: `(${active.context[index].map(v => fmt(v, 2)).join(", ")})` }),
        el("td", {}, coordinateBars({ values: active.context[index], bound, color: tones.series.context })),
      ]);
    })),
  ]);

  const breakdown = cellBreakdown(active.target, active.context, cell.x, cell.z);
  const breakdownPanel = el("div", { class: "panel inset" }, [
    el("p", { class: "panel-title", html: `Inside one entry: &nbsp;<span class="mono">U[${items[cell.x]}][${items[cell.z]}]</span>` }),
    el("p", {
      class: "formula",
      html: breakdown.terms.map(term =>
        `<span class="target-key">${fmt(term.target, 2)}</span>&thinsp;&times;&thinsp;`
        + `<span class="context-key">${fmt(term.context, 2)}</span>`).join(" &nbsp;+&nbsp; ")
        + ` &nbsp;=&nbsp; <strong>${fmt(breakdown.total, 3)}</strong>`,
    }),
    el("p", {
      class: "figure-note",
      html: `The matrix asked for <span class="mono">${fmt(matrix[cell.x][cell.z], 3)}</span>, `
        + `and rank ${active.rank} delivers <span class="mono">${fmt(breakdown.total, 3)}</span>. `
        + "Click any cell in either matrix to inspect it.",
    }),
  ]);

  const reconstruction = figure({
    title: `What rank ${active.rank} rebuilds`,
    legend: [
      { color: tones.series.target, label: "target vectors T" },
      { color: tones.series.context, label: "context vectors C" },
    ],
    body: el("div", { class: "split" }, [
      el("div", {}, factorTable),
      el("div", {}, matrixGrid({
        matrix: factorProduct(active.target, active.context),
        rowLabels: items,
        onSelect: (x, z) => actions.selectCell(x, z),
        selected: cell,
        limit: Math.max(0.1, ...matrix.flat().map(Math.abs)),
        caption: `T Cᵀ at rank ${active.rank}`,
        diagonal: "·",
      })),
    ]),
    note: `Fitted by ${active.method}. The factor vectors are not unique: `
      + "rotating T and applying the inverse rotation to C leaves every product untouched, "
      + "so read the <em>products</em>, not the coordinates.",
  });

  const errorChart = figure({
    title: "How much rank is needed",
    body: groupedBars({
      categories: fits.map(entry => `r = ${entry.rank}`),
      series: [{
        label: "off-diagonal RMSE",
        color: tones.series.target,
        values: fits.map(entry => entry.rmse),
        labelled: true,
        selected: fits.map(entry => entry.rank === active.rank),
      }],
      height: 230,
      formatter: value => fmt(value, 3),
      valueLabel: `RMSE over the ${n * (n - 1)} off-diagonal entries`,
    }),
    note: `Error is measured on the ${n * (n - 1)} off-diagonal entries only. `
      + (fits[0].rmse < 1e-9
        ? "This matrix is already rank one, so every rank reproduces it exactly. "
        : "")
      + `Rank ${n - 1} always reaches zero here, because the diagonal is free &mdash; that is a `
      + "property of this construction, not evidence that the model predicts well. "
      + "Held-out prediction is a different question, asked in <a href=\"#recovery\">Recovery</a>.",
    numbers: dataTable(["rank", "RMSE", "how it was fitted"],
      fits.map(entry => [`r = ${entry.rank}`, fmt(entry.rmse, 4), entry.method])),
  });

  return el("section", { class: "view", id: "view-model" }, [
    el("header", { class: "view-head" }, [
      el("h2", { text: "Model" }),
      el("p", {
        class: "lede",
        text: "A context-dependent model is one number per ordered pair of items: how much each "
          + "rival, just by being on the menu, shifts the appeal of the item you are looking at. "
          + "Everything else in this lab is read off that one matrix.",
      }),
    ]),
    el("div", { class: "panel" }, [
      el("p", { class: "panel-title", text: "Start from" }),
      presetChips,
      preset ? el("p", { class: "preset-blurb", text: preset.blurb }) : null,
      sizeControls,
    ]),
    editor,
    tiles,
    el("div", { class: "panel" }, [
      el("p", { class: "panel-title", text: "Low-rank structure" }),
      el("p", {
        class: "prose",
        html: "Instead of storing every pair, give each item a short <strong class=\"target-key\">target "
          + "vector</strong> and a short <strong class=\"context-key\">context vector</strong>, and let "
          + "<span class=\"mono\">U[x][z] = &lt;t<sub>x</sub>, c<sub>z</sub>&gt;</span>. The rank r is "
          + "the length of those vectors: it is a budget for how many distinct ways an item can "
          + "exert, and respond to, context.",
      }),
      rankButtons,
    ]),
    reconstruction,
    breakdownPanel,
    errorChart,
  ]);
}
