/**
 * The recovery workbench: can a model be learned back from choices alone?
 *
 * The four things the lab keeps apart are kept apart here too. Truth is
 * invented and shown only because this is a simulation; the design is the menu
 * scheme and the sample size; the data are the drawn winners; and the fit is
 * what an estimator reaches from the data by itself. The rank is chosen on a
 * validation split, and only then is the test split touched once.
 */

import { el, figure, dotPlot, lineChart, divergingBars, statTile, dataTable, verdict, matrixGrid } from "../chart.js";
import { palette } from "../palette.js";
import { fmt, fmtSigned } from "../num.js";
import { MENU_MODES, UPLOAD_LIMITS } from "../data.js";

const SOURCES = [
  { id: "lowrank", name: "Low-rank CDM", note: "Target and context vectors of a chosen rank." },
  { id: "full", name: "Full CDM", note: "Every ordered pair drawn independently." },
  { id: "mnl", name: "Logit (MNL)", note: "One score per item, no context effect at all." },
  { id: "upload", name: "A file of my own", note: "Two columns: menu, chosen." },
];

const colorOf = (model, tones) => (model.kind === "mnl"
  ? tones.series.logit
  : model.kind === "full" ? tones.series.context : tones.series.target);

export function renderRecovery(state, actions) {
  const tones = palette();
  const run = state.recovery;
  const { config } = run;

  const field = (label, control, note) => el("label", { class: "field block" }, [
    el("span", { text: label }),
    control,
    note ? el("small", { text: note }) : null,
  ]);

  const number = (key, attributes) => el("input", {
    type: "number", value: config[key], ...attributes,
    onchange: event => actions.setConfig(key, Number(event.target.value)),
  });

  const controls = el("div", { class: "control-grid" }, [
    field("Where the choices come from", el("select", {
      onchange: event => actions.setConfig("source", event.target.value),
    }, SOURCES.map(source => el("option", {
      value: source.id, text: source.name, selected: config.source === source.id,
    }))), SOURCES.find(source => source.id === config.source)?.note),
    config.source === "upload" ? null : field("Items", number("n", { min: 3, max: 8, step: 1 })),
    config.source === "lowrank"
      ? field("True rank", number("rank", { min: 1, max: Math.max(1, config.n - 1), step: 1 }))
      : null,
    config.source === "upload"
      ? null
      : field("Observations", number("observations", { min: 120, max: 20000, step: 120 })),
    config.source === "upload" ? null : field("Menus offered", el("select", {
      onchange: event => actions.setConfig("mode", event.target.value),
    }, MENU_MODES.map(mode => el("option", {
      value: mode.id, text: mode.name, selected: config.mode === mode.id,
    }))), MENU_MODES.find(mode => mode.id === config.mode)?.note),
    field("Highest rank fitted", number("maxRank", { min: 1, max: 6, step: 1 })),
    field("Restarts per rank", number("restarts", { min: 1, max: 5, step: 1 }),
      "Different initial factor values, same data."),
    field("Seed", number("seed", { min: 1, step: 1 }),
      "Fixes the data, the split and the initial values."),
  ]);

  const upload = config.source !== "upload" ? null : el("div", { class: "panel inset" }, [
    el("p", { class: "panel-title", text: "Your own choices" }),
    el("p", {
      class: "prose",
      html: "Two columns exactly, items in a menu separated by <span class=\"mono\">|</span>:"
        + "<br><span class=\"mono block\">menu,chosen<br>Chai|Coffee,Chai<br>Chai|Coffee|Juice,Coffee</span>"
        + `Between ${UPLOAD_LIMITS.minRows} and ${UPLOAD_LIMITS.maxRows} rows, `
        + `${UPLOAD_LIMITS.minItems} to ${UPLOAD_LIMITS.maxItems} distinct items, under 2&nbsp;MB. `
        + "The file is read in your browser and never sent anywhere.",
    }),
    el("input", {
      type: "file", accept: ".csv,text/csv",
      onchange: event => actions.loadFile(event.target.files[0]),
    }),
    run.uploadError ? el("p", { class: "error", text: run.uploadError }) : null,
    run.uploaded
      ? el("p", { class: "ok-note", html: `Loaded <strong>${run.uploaded.rows.length}</strong> observations `
        + `over ${run.uploaded.labels.length} items: ${run.uploaded.labels.join(", ")}. `
        + `Menu sizes: ${run.uploaded.menuSizes.map(([size, count]) => `${size} items &times;${count}`).join(", ")}.` })
      : null,
  ]);

  const actionsRow = el("div", { class: "inline-controls run-row" }, [
    el("button", {
      type: "button", class: "primary-button",
      text: run.running ? "Running…" : "Fit and compare",
      disabled: run.running || (config.source === "upload" && !run.uploaded),
      onclick: () => actions.start("comparison"),
    }),
    el("button", {
      type: "button", class: "ghost-button", text: "Sample-size study",
      disabled: run.running || config.source === "upload" || config.source === "mnl",
      onclick: () => actions.start("scaling"),
    }),
    run.running
      ? el("button", { type: "button", class: "ghost-button", text: "Cancel", onclick: actions.cancel })
      : null,
    run.result
      ? el("button", { type: "button", class: "link-button", text: "Download this run as CSV", onclick: actions.download })
      : null,
    el("span", {
      class: "run-hint",
      text: `${2 + Math.min(config.maxRank, config.n - 1) * config.restarts} fits on one split`
        + (config.source === "upload" ? "" : `, ${config.observations} observations`)
        + ". A few seconds for the defaults; longer with more items or restarts.",
    }),
  ]);

  const progress = run.running
    ? el("div", { class: "progress", role: "progressbar", "aria-valuenow": Math.round(run.progress * 100) }, [
      el("div", { class: "progress-fill", style: `width:${Math.max(3, run.progress * 100)}%` }),
      el("span", { class: "progress-text", text: `${Math.round(run.progress * 100)}%` }),
    ])
    : null;

  return el("section", { class: "view", id: "view-recovery" }, [
    el("header", { class: "view-head" }, [
      el("h2", { text: "Recovery" }),
      el("p", {
        class: "lede",
        text: "Everything so far has read a matrix we wrote down. Here the matrix is hidden and only "
          + "the winners are visible, which is the situation any real dataset puts you in.",
      }),
    ]),
    el("div", { class: "panel" }, [
      el("p", { class: "panel-title", text: "Design" }),
      controls,
      upload,
      actionsRow,
      progress,
      run.error ? el("p", { class: "error", text: run.error } ) : null,
    ]),
    run.result ? renderResult(run.result, tones) : el("p", {
      class: "prose placeholder",
      text: "No run yet. The defaults draw choices from a rank-two world over four items and fit "
        + "five estimators on one split, which takes about a second.",
    }),
  ]);
}

function renderResult(result, tones) {
  return result.task === "scaling" ? renderScaling(result, tones) : renderComparison(result, tones);
}

function renderComparison(result, tones) {
  const items = result.items;
  const models = result.models;
  const selected = models.find(model => model.selected);
  const tested = models.filter(model => model.test);
  const bestTest = tested.reduce((best, model) =>
    (!best || model.test.nll < best.test.nll ? model : best), null);

  const nllFigure = figure({
    title: "Mean negative log-likelihood, lower is better",
    legend: [
      { color: tones.muted, label: "training" },
      { color: tones.series.target, label: "validation (chooses the rank)" },
      { color: tones.series.context, label: "test (touched once, after choosing)" },
    ],
    body: dotPlot({
      rows: models.map(model => ({
        label: model.label + (model.selected ? " \u2605" : ""),
        highlight: model.selected,
        values: [model.train.nll, model.validation.nll, model.test ? model.test.nll : NaN],
      })),
      series: [
        { label: "training", color: tones.muted },
        { label: "validation", color: tones.series.target },
        { label: "test", color: tones.series.context },
      ],
      xLabel: "mean negative log-likelihood per choice",
      formatter: value => fmt(value, 3),
    }),
    note: "The scale does not start at zero, which is why these are dots and not bars. "
      + "The number at the right of each row is that model's last available score. "
      + "Only the selected rank, the logit and the full model are scored on the test split: "
      + "a rank that was not chosen has no claim on it. Training error falls with every extra "
      + "parameter, which is exactly why it cannot be used to choose anything.",
    numbers: dataTable(
      ["model", "stored parameters", "train NLL", "validation NLL", "test NLL", "test accuracy"],
      models.map(model => [
        model.label + (model.selected ? " (selected)" : ""),
        String(model.parameterCount),
        fmt(model.train.nll, 4),
        fmt(model.validation.nll, 4),
        model.test ? fmt(model.test.nll, 4) : "—",
        model.test ? fmt(model.test.accuracy, 3) : "—",
      ]),
    ),
  });

  const tiles = el("div", { class: "tiles" }, [
    statTile({
      label: "Rank chosen on validation",
      value: result.selectedRank === null ? "—" : `r = ${result.selectedRank}`,
      note: result.truth && result.truth.rank
        ? `The world it came from had rank ${result.truth.rank}.`
        : "The world it came from has no low-rank structure to find.",
      tone: result.truth && result.truth.rank
        ? (result.truth.rank === result.selectedRank ? "ok" : "warn")
        : "",
    }),
    statTile({
      label: "Best held-out fit",
      value: bestTest ? fmt(bestTest.test.nll, 3) : "—",
      note: bestTest ? bestTest.label : "",
    }),
    statTile({
      label: "Observations",
      value: `${result.counts.train} / ${result.counts.validation} / ${result.counts.test}`,
      note: "train / validation / test, from one shuffle",
    }),
    statTile({
      label: "Menu sizes drawn",
      value: result.menuSizes.map(([size]) => size).join(", "),
      note: result.menuSizes.map(([size, count]) => `${size}: ${count}`).join(" · "),
    }),
  ]);

  const unbounded = models.filter(model => model.unbounded);
  const boundsCard = unbounded.length ? verdict({
    state: "fail",
    title: `No finite maximum for ${unbounded.map(model => model.label).join(", ")}.`,
    detail: "Parameters ran off rather than settling, which happens when some item wins every "
      + "contest it appears in, or when a pair never meets. The numbers printed for those rows are "
      + "where the optimiser happened to stop and should not be read as estimates. More "
      + "observations, or menus that cover every pair, is the fix.",
  }) : null;

  const logitGap = models.find(model => model.kind === "mnl");
  const verdictCard = selected && logitGap && selected.test && logitGap.test
    ? verdict({
      state: selected.test.nll < logitGap.test.nll - 0.005 ? "ok" : "warn",
      title: selected.test.nll < logitGap.test.nll - 0.005
        ? `Context earns its parameters: ${selected.label} beats the logit by `
          + `${fmt(logitGap.test.nll - selected.test.nll, 3)} nats per choice on held-out data.`
        : "Context does not pay here: the logit is within a rounding error of the fitted CDM on "
          + "held-out data, so these choices give no evidence of a context effect.",
      detail: "A difference in mean NLL of this size on "
        + `${result.counts.test} test choices is a small sample; run a few seeds before believing it.`,
    })
    : null;

  const cyclicityFigure = result.truth && result.truth.matrix
    ? figure({
      title: "Was the cyclic structure recovered?",
      legend: [
        { color: tones.ink, label: "the world it came from" },
        { color: tones.series.target, label: "what each estimator found" },
      ],
      body: divergingBars({
        rows: [
          {
            label: "True world",
            value: result.truth.cyclicity,
            color: tones.ink,
            tip: `cyclic share ${fmt(100 * result.truth.cyclicity, 1)}%`,
          },
          ...models.map(model => ({
            label: model.label,
            value: model.cyclicity,
            color: model.kind === "mnl" ? tones.series.logit : colorOf(model, tones),
            tip: model.kind === "mnl"
              ? "A logit has one score per item, so its cyclic share is zero by construction."
              : `cyclic share ${fmt(100 * model.cyclicity, 1)}%`,
          })),
        ],
        formatter: value => `${fmt(100 * value, 1)}%`,
        label: "cyclic share of the pairwise structure",
      }),
      note: "The logit sits at zero because it cannot represent a cycle at all: its pairwise "
        + "advantages are differences of one score per item, which is a gradient by definition. "
        + "A fitted CDM can overstate the cyclic share on small samples, because noise in the "
        + "estimated advantages has no reason to be a gradient.",
    })
    : null;

  const recoveryFigure = result.recovery
    ? figure({
      title: "Distance from the true interaction matrix",
      body: divergingBars({
        rows: result.recovery
          .filter(entry => entry.rmse !== null)
          .map(entry => ({
            label: entry.label,
            value: entry.rmse,
            color: tones.series.target,
            tip: `centred off-diagonal RMSE ${fmt(entry.rmse, 3)}`,
          })),
        formatter: value => fmt(value, 3),
        label: "centred off-diagonal RMSE against the truth",
      }),
      note: "Compared after removing each matrix's own off-diagonal mean, because adding the same "
        + "constant to every interaction shifts every score in a menu equally and leaves all "
        + "choice probabilities untouched. This is a parameter-recovery diagnostic and answers a "
        + "different question from the test NLL above: a misspecified rank can sit closer to the "
        + "truth in this metric and still predict worse.",
      numbers: dataTable(["model", "centred RMSE", "cyclic share"],
        result.recovery.map(entry => [
          entry.label,
          entry.rmse === null ? "—" : fmt(entry.rmse, 4),
          `${fmt(100 * entry.cyclicity, 1)}%`,
        ])),
    })
    : el("p", {
      class: "figure-note",
      text: "Uploaded or logit-generated choices have no true CDM matrix to compare against, so no "
        + "recovery error is reported.",
    });

  const estimated = selected && selected.matrix
    ? figure({
      title: `The matrix ${selected.label} recovered`,
      body: el("div", { class: "pair" }, [
        matrixGrid({
          matrix: selected.matrix, rowLabels: items, caption: "estimated", diagonal: "·",
          limit: Math.max(0.3, ...selected.matrix.flat().map(Math.abs)),
        }),
        result.truth && result.truth.matrix
          ? matrixGrid({
            matrix: result.truth.matrix, rowLabels: items, caption: "the truth it came from",
            diagonal: "·", limit: Math.max(0.3, ...result.truth.matrix.flat().map(Math.abs)),
          })
          : null,
      ]),
      note: "Both are shown on the same colour scale. In a real problem only the left one exists.",
    })
    : null;

  const preview = result.preview && result.preview.length
    ? el("div", { class: "panel inset" }, [
      el("p", { class: "panel-title", text: "Five observations, after the shuffle" }),
      el("ul", { class: "preview" }, result.preview.map(row => el("li", {
        html: `<span class="mono">${row.menu.map(index => items[index]).join(" | ")}</span>`
          + ` &rarr; <strong>${items[row.chosen]}</strong>`,
      }))),
      el("p", {
        class: "figure-note",
        text: "This is all an estimator sees: which items were available, and which one won. "
          + "No vector and no interaction value appears anywhere in the data.",
      }),
    ])
    : null;

  return el("div", { class: "results" }, [
    tiles, boundsCard, verdictCard, nllFigure, preview, cyclicityFigure, recoveryFigure, estimated,
  ]);
}

function renderScaling(result, tones) {
  const points = result.points;
  const anchor = points[0];
  const reference = points.map(point => ({
    x: point.size,
    y: (anchor.mse * anchor.size) / point.size,
  }));
  return el("div", { class: "results" }, [
    figure({
      title: "Parameter error against training size",
      legend: [
        { color: tones.series.target, label: "mean squared error, with standard error" },
        { color: tones.faint, label: "a 1/m line through the first point", dashed: true },
      ],
      body: lineChart({
        series: [{
          label: "centred MSE",
          color: tones.series.target,
          points: points.map(point => ({ x: point.size, y: point.mse, spread: point.standardError })),
        }],
        reference: { label: "1/m", points: reference },
        logX: true, logY: true, height: 300,
        xLabel: "training observations",
        yLabel: "centred squared error",
        formatter: value => value.toExponential(1),
        xFormatter: value => fmt(value, 0),
      }),
      note: `A full CDM is refitted at each size with the same true matrix throughout, `
        + `${points[0].trials.length} times per size. Both axes are logarithmic and the dashed line is `
        + "anchored to the first point, so it shows what a 1/m rate would look like rather than "
        + "claiming one. Three browser-scale trials at four sizes is an illustration of a trend "
        + "and nothing more: it is not a convergence result.",
      numbers: dataTable(["training size", "mean centred MSE", "standard error", "trials"],
        points.map(point => [
          String(point.size), point.mse.toExponential(3), point.standardError.toExponential(2),
          point.trials.map(value => value.toExponential(2)).join(", "),
        ])),
    }),
  ]);
}
