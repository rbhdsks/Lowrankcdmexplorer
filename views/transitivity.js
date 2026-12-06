/**
 * The transitivity workbench.
 *
 * The one identity this view is organised around: the pairwise behaviour of a
 * CDM is the skew part A of its interaction matrix, A splits orthogonally into
 * a gradient and a cyclic piece, and the gradient piece *is* a Bradley-Terry
 * model. So a fitted CDM can be read as a ranking plus the curvature that no
 * ranking can hold, and the cyclic share says how much of it is which.
 */

import {
  el, figure, matrixGrid, tournamentChart, planeChart, stackedBar, divergingBars,
  statTile, dataTable, verdict, legendRow,
} from "../chart.js";
import { palette } from "../palette.js";
import { fmt, fmtSigned } from "../num.js";
import { transitivityReport } from "../transitivity.js";

const LEVELS = [
  {
    id: "weak",
    name: "Weak stochastic transitivity",
    statement: "if x beats y and y beats z, then x beats z",
  },
  {
    id: "moderate",
    name: "Moderate stochastic transitivity",
    statement: "p(x,z) is at least the smaller of p(x,y) and p(y,z)",
  },
  {
    id: "strong",
    name: "Strong stochastic transitivity",
    statement: "p(x,z) is at least the larger of p(x,y) and p(y,z)",
  },
];

export function renderTransitivity(state) {
  const tones = palette();
  const { matrix, items } = state;
  const report = transitivityReport(matrix);
  const { hodge, plane, levels, rankings, cycles, curls } = report;

  const cycleEdges = new Set();
  for (const cycle of cycles) {
    const [i, j, k] = cycle.items;
    cycleEdges.add(`${i}>${j}`);
    cycleEdges.add(`${j}>${k}`);
    cycleEdges.add(`${k}>${i}`);
  }

  const tiles = el("div", { class: "tiles" }, [
    statTile({
      label: "Cyclic share of the pairwise structure",
      value: `${fmt(100 * hodge.cyclicity, 1)}%`,
      note: hodge.cyclicity < 1e-6
        ? "Nothing cyclic. These pairs are a Bradley&#8211;Terry model."
        : "The rest is a ranking.",
      tone: hodge.cyclicity > 0.02 ? "alert" : "ok",
    }),
    statTile({
      label: "Three-item cycles",
      value: String(cycles.length),
      note: cycles.length === 0
        ? "Every triple agrees on an order."
        : cycles.slice(0, 1).map(cycle =>
          `worst: ${cycle.items.map(index => items[index]).join(" → ")} → ${items[cycle.items[0]]}`).join(""),
      tone: cycles.length ? "alert" : "ok",
    }),
    statTile({
      label: "Condorcet winner",
      value: rankings.condorcet === null ? "none" : items[rankings.condorcet],
      note: rankings.condorcet === null
        ? "No item beats every other one."
        : "Beats every other item head to head.",
      tone: rankings.condorcet === null ? "warn" : "ok",
    }),
    statTile({
      label: "Largest triangle sum",
      value: fmtSigned(curls.length ? curls[0].curl : 0, 2),
      note: curls.length
        ? `on ${curls[0].items.map(index => items[index]).join(", ")}. Zero on every triangle means no cycles anywhere.`
        : "",
    }),
  ]);

  const splitFigure = figure({
    title: "Splitting the pairwise structure in two",
    legend: [
      { color: tones.series.context, label: "gradient: the part a ranking explains" },
      { color: tones.status.alert, label: "cyclic: the part no ranking can explain" },
    ],
    body: stackedBar({
      segments: [
        { label: "ranking", value: hodge.energy.gradient, color: tones.series.context },
        { label: "cycles", value: hodge.energy.cyclic, color: tones.status.alert },
      ],
    }),
    note: "The advantage matrix <span class=\"mono\">A[x][z] = U[x][z] &minus; U[z][x]</span> is a flow on "
      + "the complete graph, and every such flow splits uniquely into a gradient "
      + "<span class=\"mono\">&theta;<sub>x</sub> &minus; &theta;<sub>z</sub></span> and a remainder that "
      + "circulates. The two parts are orthogonal, so these shares add to one hundred. "
      + "The gradient part is a Bradley&#8211;Terry model with strengths &theta;, and "
      + "&theta;<sub>x</sub> is simply x's mean advantage.",
    numbers: dataTable(["part", "energy", "share"], [
      ["gradient (ranking)", fmt(hodge.energy.gradient, 4), `${fmt(100 * (1 - hodge.cyclicity), 1)}%`],
      ["cyclic", fmt(hodge.energy.cyclic, 4), `${fmt(100 * hodge.cyclicity, 1)}%`],
      ["total", fmt(hodge.energy.total, 4), "100%"],
    ]),
  });

  const graphFigure = figure({
    title: "Who beats whom",
    legend: [
      { color: tones.muted, label: "ordinary edge" },
      { color: tones.status.alert, label: "edge on a cycle" },
    ],
    body: tournamentChart({
      labels: items,
      edges: report.edges,
      cycleEdges,
    }),
    note: "An arrow runs from the more likely winner of each pair, and its thickness is the size of "
      + "the advantage. A loop of arrows is an intransitive triple, and it is drawn in red "
      + "and named in the table below rather than left to be spotted by colour.",
  });

  const winFigure = figure({
    title: "Pairwise win probabilities",
    body: matrixGrid({
      matrix: report.wins,
      rowLabels: items,
      mode: "sequential",
      range: [0, 1],
      digits: 2,
      diagonal: "·",
      caption: "P(row item wins | the two of them)",
    }),
    note: "Only the skew part of U reaches this table, because "
      + "<span class=\"mono\">P(x | {x,z}) = &sigma;(A[x][z])</span>. Two matrices that differ by a "
      + "symmetric term are indistinguishable here and quite different on a menu of three, which "
      + "is why pairs-only data cannot pin down a context model.",
    numbers: dataTable(["", ...items],
      report.wins.map((row, x) => [items[x], ...row.map((value, z) => (x === z ? "—" : fmt(value, 3)))])),
  });

  const planeFigure = figure({
    title: "The dominant plane",
    body: planeChart({
      points: plane.coordinates,
      labels: items,
      spread: plane.angularSpread,
      wraps: plane.wraps,
      explained: plane.explained,
    }),
    note: "A rank-two advantage flow can be written "
      + "<span class=\"mono\">A[x][z] = &lambda; &middot; cross(p<sub>x</sub>, p<sub>z</sub>)</span>, so x beats "
      + "z exactly when z sits counter-clockwise of x within half a turn. A pure ranking puts every "
      + "point on one straight line through a half-plane; points that wrap past 180&deg; are a cycle "
      + "you can see. The shaded wedge is the angular spread: "
      + `<strong>${fmt((plane.angularSpread * 180) / Math.PI, 0)}&deg;</strong>, `
      + (plane.wraps
        ? "past the half-turn, so this plane carries a loop."
        : "inside a half-turn, so this plane carries no loop.")
      + ` The plane accounts for ${fmt(100 * plane.explained, 0)}% of the flow`
      + (plane.explained < 0.98 ? "; the remainder lives in further planes." : "."),
  });

  const ladder = el("div", { class: "ladder" }, LEVELS.map(level => {
    const record = levels[level.id];
    const worst = record.worst;
    return verdict({
      state: record.satisfied ? "ok" : "fail",
      title: `${level.name} &mdash; ${record.satisfied ? "holds" : `fails on ${record.violations.length} of ${record.tested} triples`}`,
      detail: `<span class="statement">${level.statement}</span>`
        + (worst
          ? `<br>Worst: with x = ${items[worst.items[0]]}, y = ${items[worst.items[1]]}, `
            + `z = ${items[worst.items[2]]}, p(x,y) = ${fmt(worst.pxy, 2)} and p(y,z) = ${fmt(worst.pyz, 2)}, `
            + `yet p(x,z) = ${fmt(worst.pxz, 2)} where ${fmt(worst.required, 2)} was required.`
          : ""),
    });
  }));

  const curlFigure = curls.length === 0 ? null : report.maxCurl < 1e-9 ? el("div", { class: "panel" }, [
    el("p", { class: "panel-title", text: "Triangle sums" }),
    el("p", {
      class: "prose",
      html: `Walk any of these ${curls.length} triangles, add the three advantages, and the total is `
        + "zero to the last decimal place. That is the definition of a gradient flow, and it is why "
        + "every transitivity condition above holds: the advantages really are differences of one "
        + "strength per item. Edit the matrix in <a href=\"#model\">Model</a>, or load a preset with "
        + "a loop in it, and non-zero sums appear here.",
    }),
  ]) : figure({
    title: "Triangle sums",
    legend: [
      { color: tones.status.alert, label: "clockwise circulation" },
      { color: tones.series.context, label: "counter-clockwise" },
    ],
    body: divergingBars({
      rows: curls.slice(0, 10).map(entry => ({
        label: entry.items.map(index => items[index]).join(" · "),
        value: entry.curl,
        color: Math.abs(entry.curl) < 1e-9
          ? tones.faint
          : (entry.curl > 0 ? tones.status.alert : tones.series.context),
        tip: `<strong>${entry.items.map(index => items[index]).join(", ")}</strong><br>`
          + `A sums to ${fmtSigned(entry.curl, 3)} around this triangle`,
      })),
      formatter: value => fmtSigned(value, 2),
      label: "sum of the three advantages around the triangle",
    }),
    note: "Walk a triangle and add the three advantages. A ranking must give zero every time, "
      + "because the terms cancel. A non-zero sum is circulation, and it is the whole of the "
      + "cyclic part &mdash; the gradient piece contributes nothing to any of these sums.",
    numbers: dataTable(["triangle", "triangle sum"],
      curls.map(entry => [entry.items.map(index => items[index]).join(", "), fmtSigned(entry.curl, 4)])),
  });

  const rankingTable = figure({
    title: "What a ranking would say",
    body: dataTable(
      ["item", "strength θ (mean advantage)", "head-to-head wins", "mean win probability"],
      rankings.bordaOrder.map(index => [
        items[index],
        fmtSigned(rankings.borda[index], 3),
        `${rankings.copeland[index]} of ${items.length - 1}`,
        fmt(rankings.meanWin[index], 3),
      ]),
    ),
    note: "&theta; is the least-squares Bradley&#8211;Terry fit to the advantages, which on a complete "
      + "graph is just each item's mean advantage. "
      + (rankings.ordersAgree
        ? "Counting wins gives the same order, as it must when there is nothing cyclic to disagree about."
        : "<strong>Counting wins gives a different order</strong>, which is what cycles do to a ranking: "
          + "two reasonable ways of aggregating the same pairs disagree.")
      + (rankings.condorcet === null
        ? " There is no Condorcet winner, so the top of this table is a convention, not a fact about the pairs."
        : ""),
  });

  const headline = hodge.cyclicity < 1e-6
    ? verdict({
      state: "ok",
      title: "These pairs are exactly Bradley&#8211;Terry.",
      detail: "Every triangle sums to zero, so the advantages are differences of a single strength "
        + "per item. All three stochastic transitivity conditions follow, and the ranking below is "
        + "the whole story of the pairs. Menus of three or more can still behave in ways no logit "
        + "model allows &mdash; see <a href=\"#context\">Context</a>.",
    })
    : verdict({
      state: "fail",
      title: `${fmt(100 * hodge.cyclicity, 1)}% of the pairwise structure is cyclic.`,
      detail: "No assignment of one strength per item can reproduce these pairs. The gradient part "
        + "below is the closest a ranking gets; the rest circulates.",
    });

  return el("section", { class: "view", id: "view-transitivity" }, [
    el("header", { class: "view-head" }, [
      el("h2", { text: "Transitivity" }),
      el("p", {
        class: "lede",
        text: "Pairwise contests are the one place a context model has nowhere to hide: a two-item "
          + "menu sees only the difference U[x][z] minus U[z][x]. That difference either comes from "
          + "a ranking or it does not, and the split is exact.",
      }),
    ]),
    tiles,
    headline,
    splitFigure,
    el("div", { class: "pair" }, [graphFigure, winFigure]),
    planeFigure,
    el("div", { class: "panel" }, [
      el("p", { class: "panel-title", text: "The three stochastic transitivity conditions" }),
      el("p", {
        class: "prose",
        html: "Each is checked on every ordered triple where x is at least as likely to beat y as not, "
          + "and y at least as likely to beat z. They are nested: strong implies moderate implies weak, "
          + "so a model can satisfy the first and fail the last two.",
      }),
      ladder,
    ]),
    curlFigure,
    rankingTable,
  ]);
}
