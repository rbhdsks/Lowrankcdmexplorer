/**
 * State, routing and the worker's life cycle. All arithmetic lives in the
 * modules this file imports; nothing is computed here.
 */

import { copyMatrix, zeroMatrix, fmt } from "./num.js";
import { PRESETS, presetById } from "./presets.js";
import { parseChoiceCSV, UPLOAD_LIMITS } from "./data.js";
import { renderModel } from "./views/model.js";
import { renderContext } from "./views/context.js";
import { renderTransitivity } from "./views/transitivity.js";
import { renderRecovery } from "./views/recovery.js";
import { renderExample } from "./views/example.js";

const VIEWS = [
  { id: "model", name: "Model", render: renderModel },
  { id: "context", name: "Context", render: renderContext },
  { id: "transitivity", name: "Transitivity", render: renderTransitivity },
  { id: "recovery", name: "Recovery", render: renderRecovery },
  { id: "example", name: "Worked example", render: renderExample },
];

const firstPreset = PRESETS.find(preset => preset.id === "mixed");

const state = {
  view: "model",
  presetId: firstPreset.id,
  items: [...firstPreset.items],
  matrix: firstPreset.build(),
  rank: 1,
  selectedCell: { x: 0, z: 1 },
  menu: [0, 1, 2, 3],
  oddsX: 0,
  oddsY: 1,
  exampleRank: 2,
  exampleObservation: 5,
  recovery: {
    config: {
      source: "lowrank", n: 4, rank: 2, observations: 2400, mode: "mixed",
      seed: 20260831, maxRank: 3, restarts: 2, scale: 0.9, trials: 3,
      items: ["Alpha", "Beta", "Gamma", "Delta"],
    },
    running: false,
    progress: 0,
    result: null,
    error: null,
    uploaded: null,
    uploadError: null,
    worker: null,
  },
};

const ITEM_NAMES = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta"];

/* ------------------------------------------------------------------ actions */

const actions = {
  loadPreset(id) {
    const preset = presetById(id);
    state.presetId = id;
    state.items = [...preset.items];
    state.matrix = preset.build();
    state.rank = Math.min(state.rank, state.items.length - 1);
    state.selectedCell = { x: 0, z: 1 };
    state.menu = state.items.map((_, index) => index);
    state.oddsX = 0;
    state.oddsY = 1;
    render();
  },
  editCell(x, z, value) {
    if (!Number.isFinite(value)) return;
    state.matrix = copyMatrix(state.matrix);
    state.matrix[x][z] = Math.max(-4, Math.min(4, value));
    state.presetId = null;
    state.selectedCell = { x, z };
    render();
  },
  selectCell(x, z) {
    if (x === z) return;
    state.selectedCell = { x, z };
    render();
  },
  setRank(rank) {
    state.rank = rank;
    render();
  },
  addItem() {
    const n = state.items.length;
    if (n >= 8) return;
    const matrix = zeroMatrix(n + 1);
    for (let x = 0; x < n; x += 1) for (let z = 0; z < n; z += 1) matrix[x][z] = state.matrix[x][z];
    state.matrix = matrix;
    state.items = [...state.items, ITEM_NAMES[n] ?? `Item ${n + 1}`];
    state.menu = [...state.menu, n];
    state.presetId = null;
    render();
  },
  removeItem() {
    const n = state.items.length;
    if (n <= 3) return;
    state.matrix = state.matrix.slice(0, n - 1).map(row => row.slice(0, n - 1));
    state.items = state.items.slice(0, n - 1);
    state.menu = state.menu.filter(index => index < n - 1);
    if (state.menu.length < 2) state.menu = [0, 1];
    state.rank = Math.min(state.rank, n - 2);
    state.selectedCell = { x: 0, z: 1 };
    state.oddsX = 0;
    state.oddsY = 1;
    state.presetId = null;
    render();
  },
  clearMatrix() {
    state.matrix = zeroMatrix(state.items.length);
    state.presetId = null;
    render();
  },
  toggleMenuItem(index) {
    const next = state.menu.includes(index)
      ? state.menu.filter(item => item !== index)
      : [...state.menu, index].sort((a, b) => a - b);
    if (next.length < 2) return;
    state.menu = next;
    if (!next.includes(state.oddsX) || !next.includes(state.oddsY)) {
      [state.oddsX, state.oddsY] = next;
    }
    render();
  },
  setOddsPair(x, y) {
    if (x === y) return;
    state.oddsX = x;
    state.oddsY = y;
    render();
  },
  setExampleRank(rank) {
    state.exampleRank = rank;
    render();
  },
  setExampleObservation(index) {
    state.exampleObservation = index;
    render();
  },
  setConfig(key, value) {
    const { config } = state.recovery;
    config[key] = value;
    if (key === "n") {
      config.n = Math.max(3, Math.min(8, Math.round(value)));
      config.items = ITEM_NAMES.slice(0, config.n);
      config.rank = Math.min(config.rank, config.n - 1);
      config.maxRank = Math.min(config.maxRank, config.n - 1);
    }
    render();
  },
  async loadFile(file) {
    const run = state.recovery;
    run.uploadError = null;
    run.uploaded = null;
    if (!file) return render();
    if (file.size >= UPLOAD_LIMITS.maxBytes) {
      run.uploadError = "That file is 2 MB or larger; this lab reads smaller files only.";
      return render();
    }
    try {
      const parsed = parseChoiceCSV(await file.text());
      run.uploaded = parsed;
      run.config.items = parsed.labels;
      run.config.n = parsed.labels.length;
      run.config.maxRank = Math.min(run.config.maxRank, parsed.labels.length - 1);
    } catch (error) {
      run.uploadError = error.message;
    }
    render();
  },
  start(task) {
    const run = state.recovery;
    if (run.running) return;
    run.running = true;
    run.progress = 0;
    run.error = null;
    render();
    const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    run.worker = worker;
    worker.addEventListener("message", (event) => {
      const message = event.data;
      if (message.type === "progress") {
        run.progress = message.progress;
        updateProgress();
        return;
      }
      if (message.type === "result") run.result = message.result;
      if (message.type === "error") run.error = message.message;
      run.running = false;
      worker.terminate();
      run.worker = null;
      render();
    });
    worker.addEventListener("error", (event) => {
      run.error = event.message || "The run could not be started.";
      run.running = false;
      worker.terminate();
      run.worker = null;
      render();
    });
    const config = { ...run.config, uploaded: run.uploaded, items: run.config.items };
    worker.postMessage({ task, config });
  },
  cancel() {
    const run = state.recovery;
    if (run.worker) run.worker.terminate();
    run.worker = null;
    run.running = false;
    render();
  },
  download() {
    const { result } = state.recovery;
    if (!result) return;
    const rows = result.task === "scaling"
      ? [
        ["training_size", "trial", "centred_squared_error"],
        ...result.points.flatMap(point =>
          point.trials.map((value, index) => [point.size, index + 1, value])),
      ]
      : [
        ["model", "rank", "stored_parameters", "train_nll", "validation_nll", "test_nll",
          "test_accuracy", "cyclic_share", "selected"],
        ...result.models.map(model => [
          model.label, model.rank ?? "", model.parameterCount,
          model.train.nll, model.validation.nll,
          model.test ? model.test.nll : "", model.test ? model.test.accuracy : "",
          model.cyclicity, model.selected ? "yes" : "no",
        ]),
      ];
    const text = rows.map(row => row.join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `context-lab-${result.task}-${state.recovery.config.seed}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  },
  setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("context-lab-theme", theme);
    } catch {
      /* a refused storage write is not worth interrupting anyone over */
    }
    render();
  },
};

/* ------------------------------------------------------------------ render */

function updateProgress() {
  const fill = document.querySelector(".progress-fill");
  const text = document.querySelector(".progress-text");
  if (!fill) return;
  fill.style.width = `${Math.max(3, state.recovery.progress * 100)}%`;
  if (text) text.textContent = `${Math.round(state.recovery.progress * 100)}%`;
}

function renderTabs() {
  const nav = document.getElementById("tabs");
  nav.replaceChildren(...VIEWS.map((view) => {
    const link = document.createElement("a");
    link.href = `#${view.id}`;
    link.textContent = view.name;
    link.className = view.id === state.view ? "tab selected" : "tab";
    if (view.id === state.view) link.setAttribute("aria-current", "page");
    return link;
  }));
}

function renderChip() {
  const chip = document.getElementById("model-chip");
  const preset = state.presetId ? presetById(state.presetId) : null;
  chip.replaceChildren();
  const label = document.createElement("span");
  label.textContent = preset ? preset.name : "Edited matrix";
  const detail = document.createElement("span");
  detail.className = "chip-detail";
  detail.textContent = `${state.items.length} items`;
  chip.append(label, detail);
}

function render() {
  const view = VIEWS.find(entry => entry.id === state.view) ?? VIEWS[0];
  renderTabs();
  renderChip();
  const main = document.getElementById("main");
  main.replaceChildren(view.render(state, actions));
  const themeButton = document.getElementById("theme-toggle");
  const dark = document.documentElement.dataset.theme === "dark";
  themeButton.textContent = dark ? "Light" : "Dark";
  themeButton.setAttribute("aria-label", dark ? "Switch to the light theme" : "Switch to the dark theme");
}

function routeFromHash() {
  const id = location.hash.replace("#", "");
  state.view = VIEWS.some(view => view.id === id) ? id : "model";
}

export function start() {
  try {
    const stored = localStorage.getItem("context-lab-theme");
    if (stored) document.documentElement.dataset.theme = stored;
    else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
      document.documentElement.dataset.theme = "dark";
    }
  } catch {
    /* no stored preference is available; the light theme is the default */
  }
  document.getElementById("theme-toggle").addEventListener("click", () => {
    actions.setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });
  window.addEventListener("hashchange", () => {
    routeFromHash();
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  routeFromHash();
  render();
}

start();
