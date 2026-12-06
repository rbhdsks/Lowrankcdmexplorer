/**
 * The context workbench: what happens to a menu when another item joins it.
 *
 * The exact statement the view is built on: adding z to a menu multiplies the
 * odds of x against y by exp(U[x][z] - U[y][z]). Nothing is estimated here;
 * every number is arithmetic on the matrix from the Model view.
 */

import { el, figure, groupedBars, divergingBars, lineChart, statTile, dataTable, verdict } from "../chart.js";
import { palette } from "../palette.js";
import { fmt, fmtSigned } from "../num.js";
import { menuProbabilities, menuScores, logOddsShift, iiaDeviation } from "../model.js";

export function renderContext(state, actions) {
  const tones = palette();
  const { matrix, items } = state;
  const n = items.length;
  const menu = state.menu.length >= 2 ? state.menu : [0, 1];
  const probabilities = menuProbabilities(matrix, menu);
  const scores = menuScores(matrix, menu);
  const iia = iiaDeviation(matrix);

  let { oddsX, oddsY } = state;
  if (!menu.includes(oddsX) || !menu.includes(oddsY) || oddsX === oddsY) {
    [oddsX, oddsY] = menu;
  }
  const oddsOf = (set) => {
    const probability = menuProbabilities(matrix, set);
    return probability[set.indexOf(oddsX)] / probability[set.indexOf(oddsY)];
  };
  const baseOdds = oddsOf([oddsX, oddsY].sort((a, b) => a - b));
  const currentOdds = oddsOf(menu);

  const itemToggles = el("div", { class: "chips" }, items.map((item, index) => el("button", {
    type: "button",
    class: `chip${menu.includes(index) ? " selected" : ""}`,
    "aria-pressed": String(menu.includes(index)),
    text: item,
    onclick: () => actions.toggleMenuItem(index),
  })));

  const pairPicker = el("div", { class: "inline-controls" }, [
    el("label", { class: "field" }, [
      el("span", { text: "Compare" }),
      el("select", {
        onchange: event => actions.setOddsPair(Number(event.target.value), oddsY),
      }, menu.map(index => el("option", {
        value: index, text: items[index], selected: index === oddsX,
      }))),
    ]),
    el("label", { class: "field" }, [
      el("span", { text: "against" }),
      el("select", {
        onchange: event => actions.setOddsPair(oddsX, Number(event.target.value)),
      }, menu.map(index => el("option", {
        value: index, text: items[index], selected: index === oddsY,
      }))),
    ]),
  ]);

  const probabilityFigure = figure({
    title: `Choice probabilities on this menu`,
    body: groupedBars({
      categories: menu.map(index => items[index]),
      series: [{
        label: "P(item | menu)",
        color: tones.series.target,
        values: probabilities,
        labelled: true,
      }],
      height: 240,
      formatter: value => fmt(value, 3),
      valueLabel: "probability",
    }),
    note: `Each score is the sum of the other menu members' effects on that item: `
      + menu.map((x, k) => `<span class="mono">s(${items[x]}) = ${fmt(scores[k], 2)}</span>`).join(", ")
      + ". The probabilities are their softmax.",
    numbers: dataTable(["item", "score s(x|S)", "P(x|S)"],
      menu.map((x, k) => [items[x], fmt(scores[k], 3), fmt(probabilities[k], 4)])),
  });

  const candidates = items
    .map((item, index) => index)
    .filter(index => index !== oddsX && index !== oddsY);
  const shiftRows = candidates.map(z => {
    const shift = logOddsShift(matrix, oddsX, oddsY, z);
    return {
      label: items[z],
      value: shift,
      color: shift >= 0 ? tones.series.target : tones.series.logit,
      tip: `<strong>${items[z]} joins the menu</strong><br>`
        + `log-odds shift ${fmtSigned(shift, 3)}<br>`
        + `odds of ${items[oddsX]} against ${items[oddsY]} &times; ${fmt(Math.exp(shift), 3)}`,
    };
  });

  const decoyFigure = candidates.length === 0 ? null : figure({
    title: `Who helps ${items[oddsX]} against ${items[oddsY]}`,
    legend: [
      { color: tones.series.target, label: `helps ${items[oddsX]}` },
      { color: tones.series.logit, label: `helps ${items[oddsY]}` },
    ],
    body: divergingBars({
      rows: shiftRows,
      formatter: value => `×${fmt(Math.exp(value), 2)}`,
      label: `odds multiplier on ${items[oddsX]} : ${items[oddsY]}`,
    }),
    note: "This is the whole of the model's context effect, in one line: "
      + "<span class=\"mono\">odds(x : y) &times;= exp(U[x][z] &minus; U[y][z])</span> when z joins the menu. "
      + "A multiplier of one means z is irrelevant to that contest, which is exactly what the "
      + "independence axiom demands of every rival.",
    numbers: dataTable(["item added", "U[x][z]", "U[y][z]", "log-odds shift", "odds multiplier"],
      candidates.map(z => [
        items[z], fmt(matrix[oddsX][z], 3), fmt(matrix[oddsY][z], 3),
        fmtSigned(logOddsShift(matrix, oddsX, oddsY, z), 3),
        `×${fmt(Math.exp(logOddsShift(matrix, oddsX, oddsY, z)), 3)}`,
      ])),
  });

  const growth = [];
  const running = [oddsX, oddsY].sort((a, b) => a - b);
  growth.push({ x: 2, y: oddsOf(running) });
  for (const z of candidates) {
    running.push(z);
    running.sort((a, b) => a - b);
    growth.push({ x: running.length, y: oddsOf(running.slice()) });
  }

  const growthFigure = growth.length < 2 ? null : figure({
    title: "The same contest, on a growing menu",
    legend: [
      { color: tones.series.target, label: `odds of ${items[oddsX]} against ${items[oddsY]}` },
      { color: tones.faint, label: "what independence would require", dashed: true },
    ],
    body: lineChart({
      series: [{
        label: `${items[oddsX]} : ${items[oddsY]}`,
        color: tones.series.target,
        points: growth,
      }],
      reference: {
        label: "independence",
        points: growth.map(point => ({ x: point.x, y: growth[0].y })),
      },
      height: 250,
      xLabel: "items on the menu",
      yLabel: "odds",
      formatter: value => fmt(value, 2),
      xFormatter: value => fmt(value, 0),
    }),
    note: "Items are added in the order they appear above. Under the independence axiom this "
      + "line would be flat, because a contest between two items would not care who else is "
      + "present. Any slope is a context effect.",
  });

  const exact = iia.worst < 1e-9;
  return el("section", { class: "view", id: "view-context" }, [
    el("header", { class: "view-head" }, [
      el("h2", { text: "Context" }),
      el("p", {
        class: "lede",
        text: "A logit model says a contest between two items is settled between those two items. "
          + "This view puts that claim on the screen and lets the matrix break it.",
      }),
    ]),
    el("div", { class: "panel" }, [
      el("p", { class: "panel-title", text: "Menu" }),
      itemToggles,
      el("p", { class: "figure-note", text: "At least two items. Everything below is computed on this menu." }),
      pairPicker,
    ]),
    el("div", { class: "tiles" }, [
      statTile({
        label: `Odds, ${items[oddsX]} against ${items[oddsY]}`,
        value: fmt(currentOdds, 2),
        note: `On the bare pair it is ${fmt(baseOdds, 2)}.`,
      }),
      statTile({
        label: "Moved by the rest of the menu",
        value: `×${fmt(currentOdds / baseOdds, 2)}`,
        note: Math.abs(Math.log(currentOdds / baseOdds)) < 1e-6
          ? "This menu leaves the contest alone."
          : "A logit model would print &times;1.00 here, whatever the menu.",
        tone: Math.abs(Math.log(currentOdds / baseOdds)) > 0.02 ? "warn" : "ok",
      }),
      statTile({
        label: "Menu size",
        value: String(menu.length),
        note: `out of ${n} items`,
      }),
    ]),
    verdict({
      state: exact ? "ok" : "warn",
      title: exact
        ? "Independence of irrelevant alternatives holds exactly."
        : "Independence of irrelevant alternatives fails.",
      detail: exact
        ? "Every column of U holds a single number, which is the one shape of matrix that satisfies "
          + "the axiom. The model is then a multinomial logit with scores &theta;<sub>x</sub> = &minus;g<sub>x</sub>, "
          + "and no menu can change any contest."
        : `The worst case is <strong>${items[iia.pair.context]}</strong>, which moves the odds of `
          + `${items[iia.pair.target]} against ${items[iia.pair.rival]} by `
          + `&times;${fmt(Math.exp(iia.pair.shift), 2)}. Note what this does <em>not</em> say: a broken `
          + `independence axiom is not an intransitive one. <a href="#transitivity">Transitivity</a> `
          + `asks that question separately.`,
    }),
    probabilityFigure,
    decoyFigure,
    growthFigure,
  ]);
}
