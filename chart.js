/**
 * Every figure in the lab, drawn by hand in SVG. There is no charting
 * dependency, so the repository has nothing to install and nothing to pin.
 *
 * House rules, applied here rather than left to each caller: thin marks,
 * rounded data ends, a two-pixel gap between neighbouring fills, recessive
 * grids, selective direct labels instead of a number on every mark, a legend
 * whenever two or more series share a frame, and a hover read-out on anything
 * with marks. Colour roles come from palette.js and are never chosen locally.
 */

import { palette, divergingColor, sequentialColor, readableOn } from "./palette.js";
import { fmt, fmtSigned } from "./num.js";

const NS = "http://www.w3.org/2000/svg";
const WIDTH = 720;

export function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  applyAttributes(node, attributes);
  append(node, children);
  return node;
}

export function svgNode(tag, attributes = {}, children = []) {
  const node = document.createElementNS(NS, tag);
  applyAttributes(node, attributes);
  append(node, children);
  return node;
}

function applyAttributes(node, attributes) {
  for (const [key, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.setAttribute("class", value);
    else if (key === "text") node.textContent = value;
    else if (key === "html") node.innerHTML = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else node.setAttribute(key, value);
  }
}

function append(node, children) {
  for (const child of [children].flat(3)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/* ---------------------------------------------------------------- tooltips */

let tip;

function tooltip() {
  if (!tip) {
    tip = el("div", { class: "tip", role: "status", "aria-live": "off" });
    document.body.append(tip);
  }
  return tip;
}

/** One hover read-out for every mark in the lab. */
export function withTip(node, html) {
  const show = (event) => {
    const box = tooltip();
    box.innerHTML = html;
    box.classList.add("visible");
    const point = event.touches ? event.touches[0] : event;
    const bounds = box.getBoundingClientRect();
    const left = Math.min(window.innerWidth - bounds.width - 12, Math.max(8, point.clientX + 14));
    const top = Math.max(8, point.clientY - bounds.height - 12);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  };
  const hide = () => tooltip().classList.remove("visible");
  node.addEventListener("pointerenter", show);
  node.addEventListener("pointermove", show);
  node.addEventListener("pointerleave", hide);
  node.addEventListener("blur", hide);
  node.addEventListener("focus", event => show({
    clientX: event.target.getBoundingClientRect().left + 20,
    clientY: event.target.getBoundingClientRect().top + 20,
  }));
  return node;
}

/* -------------------------------------------------------------- scaffolding */

export function figure({ title, note, legend, body, numbers }) {
  const children = [];
  if (title) children.push(el("h4", { class: "figure-title", text: title }));
  if (legend) children.push(legendRow(legend));
  children.push(el("div", { class: "figure-body" }, body));
  if (note) children.push(el("p", { class: "figure-note", html: note }));
  if (numbers) {
    const panel = el("div", { class: "figure-numbers", hidden: true }, numbers);
    const toggle = el("button", {
      class: "link-button", type: "button", text: "Show the numbers",
      "aria-expanded": "false",
      onclick: () => {
        const open = panel.hidden;
        panel.hidden = !open;
        toggle.textContent = open ? "Hide the numbers" : "Show the numbers";
        toggle.setAttribute("aria-expanded", String(open));
      },
    });
    children.push(toggle, panel);
  }
  return el("figure", { class: "figure" }, children);
}

export function legendRow(entries) {
  return el("ul", { class: "legend" }, entries.map(entry => el("li", {}, [
    el("span", {
      class: `swatch${entry.dashed ? " dashed" : ""}`,
      style: `--swatch:${entry.color}`,
    }),
    el("span", { text: entry.label }),
  ])));
}

function niceTicks(low, high, count = 5) {
  if (!Number.isFinite(low) || !Number.isFinite(high) || low === high) return [low];
  const raw = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * magnitude).find(value => value >= raw) ?? magnitude * 10;
  const ticks = [];
  for (let value = Math.ceil(low / step) * step; value <= high + step / 2; value += step) {
    ticks.push(Number(value.toFixed(10)));
  }
  return ticks;
}

function dataTable(head, rows) {
  return el("table", { class: "data-table" }, [
    el("thead", {}, el("tr", {}, head.map(label => el("th", { scope: "col", text: label })))),
    el("tbody", {}, rows.map(row => el("tr", {}, row.map((cell, index) =>
      (index === 0
        ? el("th", { scope: "row", text: cell })
        : el("td", { text: cell })))))),
  ]);
}

export { dataTable, niceTicks };

/* ------------------------------------------------------------- matrix grid */

/**
 * The interaction matrix, as an HTML table so that it can be edited and read
 * by a screen reader. The fill carries magnitude; the printed number carries
 * the value, so colour is never the only encoding.
 */
export function matrixGrid({
  matrix, rowLabels, columnLabels = rowLabels, mode = "diverging", limit,
  digits = 2, editable = false, onEdit, onSelect, selected, caption,
  diagonal = "—", range = [0, 1], formatter,
}) {
  const tones = palette();
  const n = matrix.length;
  const bound = limit ?? Math.max(0.1, ...matrix.flatMap((row, x) =>
    row.map((value, z) => (x === z ? 0 : Math.abs(value)))));
  const colorFor = value => (mode === "diverging"
    ? divergingColor(value, bound)
    : sequentialColor(value, range[0], range[1]));
  const show = formatter ?? (value => fmt(value, digits));

  const header = el("tr", {}, [
    el("th", { class: "corner", scope: "col", html: "<span>target \\ context</span>" }),
    ...columnLabels.map(label => el("th", { scope: "col", class: "context-head", text: label })),
  ]);
  const body = matrix.map((row, x) => el("tr", {}, [
    el("th", { scope: "row", class: "target-head", text: rowLabels[x] }),
    ...row.map((value, z) => {
      if (x === z) return el("td", { class: "cell diagonal", text: diagonal });
      const background = colorFor(value);
      const isSelected = selected && selected.x === x && selected.z === z;
      const classes = `cell${isSelected ? " selected" : ""}${onSelect ? " clickable" : ""}`;
      const label = `${columnLabels[z]} acting on ${rowLabels[x]}`;
      if (editable) {
        const input = el("input", {
          type: "number", step: "0.05", min: "-4", max: "4",
          value: show(value), "aria-label": label,
          style: `background:${background};color:${readableOn(background)}`,
          onchange: event => onEdit(x, z, Number(event.target.value)),
          onfocus: () => onSelect && onSelect(x, z),
        });
        return el("td", { class: classes }, input);
      }
      const cell = el("td", {
        class: classes,
        style: `background:${background};color:${readableOn(background)}`,
        tabindex: onSelect ? 0 : null,
        onclick: () => onSelect && onSelect(x, z),
        onkeydown: event => {
          if (onSelect && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            onSelect(x, z);
          }
        },
        text: show(value),
      });
      return withTip(cell, `<strong>${label}</strong><br>${show(value)}`);
    }),
  ]));
  return el("div", { class: "matrix-wrap" }, el("table", { class: "matrix" }, [
    caption ? el("caption", { text: caption }) : null,
    el("thead", {}, header),
    el("tbody", {}, body),
  ]));
}

/* --------------------------------------------------------------- bar charts */

/** Grouped vertical bars. Categories across, one bar per series in each. */
export function groupedBars({
  categories, series, height = 260, formatter = value => fmt(value, 3),
  valueLabel = "", zeroBased = true, labelEvery = 1,
}) {
  const tones = palette();
  const left = 58;
  const right = 14;
  const bottom = 46;
  const top = 28;
  const values = series.flatMap(entry => entry.values.filter(Number.isFinite));
  const high = Math.max(...values, zeroBased ? 0 : -Infinity);
  const low = zeroBased ? Math.min(0, ...values) : Math.min(...values);
  const span = high - low;
  // An all-but-identical set of values would otherwise be drawn as full-height
  // bars over a column of identical tick labels.
  const flat = span < Math.max(1e-9, Math.abs(high) * 1e-6);
  const pad = flat ? Math.max(Math.abs(high), 1) * 0.5 : span;
  const padded = { low: low - pad * 0.04, high: high + pad * 0.14 };
  const y = value => top + (height - top - bottom)
    * (1 - (value - padded.low) / (padded.high - padded.low));
  const baseline = zeroBased
    ? y(Math.min(Math.max(0, padded.low), padded.high))
    : height - bottom;
  const slotWidth = (WIDTH - left - right) / categories.length;
  const barWidth = Math.min(34, (slotWidth - 14) / series.length - 2);
  const children = [];
  const ticks = niceTicks(padded.low, padded.high, 4)
    .filter(tick => tick >= padded.low - 1e-12 && tick <= padded.high + 1e-12);
  for (const tick of ticks) {
    children.push(svgNode("line", {
      x1: left, x2: WIDTH - right, y1: y(tick), y2: y(tick),
      stroke: tones.grid, "stroke-width": 1, "stroke-dasharray": tick === 0 ? "" : "2 4",
    }));
    children.push(svgNode("text", {
      x: left - 8, y: y(tick) + 4, "text-anchor": "end",
      class: "axis-text", text: fmt(tick, Math.abs(tick) < 1 && tick !== 0 ? 3 : 2),
    }));
  }
  categories.forEach((category, index) => {
    const centre = left + slotWidth * (index + 0.5);
    const groupWidth = series.length * (barWidth + 2) - 2;
    series.forEach((entry, order) => {
      const value = entry.values[index];
      if (!Number.isFinite(value)) return;
      const x = centre - groupWidth / 2 + order * (barWidth + 2);
      const topY = Math.min(y(value), baseline);
      const barHeight = Math.max(2, Math.abs(y(value) - baseline));
      const bar = svgNode("rect", {
        x, y: topY, width: barWidth, height: barHeight, rx: 4,
        fill: entry.color, stroke: tones.surface, "stroke-width": 1,
        class: entry.selected?.[index] ? "bar selected-bar" : "bar",
        tabindex: 0, role: "img",
        "aria-label": `${category}, ${entry.label}: ${formatter(value)}`,
      });
      children.push(withTip(bar,
        `<strong>${category}</strong><br>${entry.label}: ${formatter(value)}`));
      if (series.length <= 2 || entry.labelled) {
        children.push(svgNode("text", {
          x: x + barWidth / 2, y: topY - 6, "text-anchor": "middle",
          class: "value-text", text: formatter(value),
        }));
      }
    });
    if (index % labelEvery === 0) {
      children.push(svgNode("text", {
        x: centre, y: height - bottom + 20, "text-anchor": "middle",
        class: "axis-text strong", text: category,
      }));
    }
  });
  if (valueLabel) {
    children.push(svgNode("text", { x: 2, y: 12, class: "axis-text", text: valueLabel }));
  }
  if (flat) {
    children.push(svgNode("text", {
      x: WIDTH - right, y: 12, "text-anchor": "end", class: "axis-text",
      text: "every value is the same to within rounding",
    }));
  }
  return frame(children, height);
}

/**
 * A horizontal dot plot. Values such as a mean log-likelihood differ in the
 * third decimal place, where a bar chart would have to truncate its axis and
 * so misstate the ratios; dots carry position without implying an area, and
 * are the honest form on a scale that does not start at zero.
 */
export function dotPlot({
  rows, series, height, formatter = value => fmt(value, 3), xLabel = "", markLast = true,
}) {
  const tones = palette();
  const rowHeight = 34;
  const left = 132;
  const right = 64;
  const top = 16;
  const total = height ?? rows.length * rowHeight + 58;
  const values = rows.flatMap(row => row.values.filter(Number.isFinite));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low || Math.abs(high) || 1) * 0.12;
  const xAt = value => left + ((value - low + pad) / ((high - low) + 2 * pad)) * (WIDTH - left - right);
  const children = [];
  for (const tick of niceTicks(low - pad, high + pad, 4)
    .filter(tick => tick >= low - pad && tick <= high + pad)) {
    children.push(svgNode("line", {
      x1: xAt(tick), x2: xAt(tick), y1: top - 4, y2: top + rows.length * rowHeight,
      stroke: tones.grid, "stroke-width": 1, "stroke-dasharray": "2 4",
    }));
    children.push(svgNode("text", {
      x: xAt(tick), y: top + rows.length * rowHeight + 18, "text-anchor": "middle",
      class: "axis-text", text: formatter(tick),
    }));
  }
  rows.forEach((row, index) => {
    const y = top + index * rowHeight + rowHeight / 2;
    children.push(svgNode("line", {
      x1: left, x2: WIDTH - right, y1: y, y2: y,
      stroke: row.highlight ? tones.faint : tones.grid, "stroke-width": 1,
    }));
    children.push(svgNode("text", {
      x: left - 12, y: y + 4, "text-anchor": "end",
      class: `axis-text${row.highlight ? " strong" : ""}`,
      text: row.label,
    }));
    const present = row.values
      .map((value, order) => ({ value, order }))
      .filter(entry => Number.isFinite(entry.value));
    for (const { value, order } of present) {
      const marker = svgNode("circle", {
        cx: xAt(value), cy: y, r: 6, fill: series[order].color,
        stroke: tones.surface, "stroke-width": 2, tabindex: 0, role: "img",
        "aria-label": `${row.label}, ${series[order].label}: ${formatter(value)}`,
      });
      children.push(withTip(marker,
        `<strong>${row.label}</strong><br>${series[order].label}: ${formatter(value)}`));
    }
    if (markLast && present.length) {
      const last = present[present.length - 1];
      children.push(svgNode("text", {
        x: WIDTH - right + 10, y: y + 4, "text-anchor": "start",
        class: "value-text", text: formatter(last.value),
      }));
    }
  });
  if (xLabel) {
    children.push(svgNode("text", {
      x: (WIDTH + left) / 2, y: total - 4, "text-anchor": "middle",
      class: "axis-text", text: xLabel,
    }));
  }
  return frame(children, total);
}

/** Horizontal bars that run both ways from a centre line. */
export function divergingBars({ rows, height, formatter = value => fmtSigned(value, 2), label = "" }) {
  const tones = palette();
  const rowHeight = 26;
  const left = 150;
  const right = 60;
  const total = height ?? rows.length * rowHeight + 34;
  const bound = Math.max(1e-9, ...rows.map(row => Math.abs(row.value)));
  const empty = bound < 1e-9 * 10;
  // With every value on one side of zero a centred axis would waste half the
  // frame, so the baseline moves to that edge.
  const oneSided = rows.every(row => row.value >= 0) || rows.every(row => row.value <= 0);
  const track = WIDTH - left - right;
  const middle = oneSided
    ? (rows.every(row => row.value >= 0) ? left : WIDTH - right)
    : left + track / 2;
  const half = oneSided ? track : track / 2;
  const children = [svgNode("line", {
    x1: middle, x2: middle, y1: 6, y2: rows.length * rowHeight + 8,
    stroke: tones.grid, "stroke-width": 1,
  })];
  rows.forEach((row, index) => {
    const y = 8 + index * rowHeight;
    const width = Math.max(2, (Math.abs(row.value) / bound) * half * 0.88);
    const x = row.value >= 0 ? middle : middle - width;
    const color = row.color ?? (row.value >= 0 ? tones.series.target : tones.series.logit);
    children.push(svgNode("text", {
      x: left - 10, y: y + rowHeight / 2 + 1, "text-anchor": "end",
      class: "axis-text strong", text: row.label,
    }));
    const bar = svgNode("rect", {
      x, y: y + 4, width, height: rowHeight - 10, rx: 4, fill: color,
      stroke: tones.surface, "stroke-width": 1, tabindex: 0, role: "img",
      "aria-label": `${row.label}: ${formatter(row.value)}`,
    });
    children.push(withTip(bar, `<strong>${row.label}</strong><br>${row.tip ?? formatter(row.value)}`));
    children.push(svgNode("text", {
      x: row.value >= 0 ? x + width + 6 : x - 6, y: y + rowHeight / 2 + 1,
      "text-anchor": row.value >= 0 ? "start" : "end",
      class: "value-text", text: formatter(row.value),
    }));
  });
  if (label) {
    children.push(svgNode("text", {
      x: middle, y: rows.length * rowHeight + 26, "text-anchor": "middle",
      class: "axis-text", text: label,
    }));
  }
  return frame(children, total);
}

/** One stacked bar: how a total splits between named parts. */
export function stackedBar({ segments, height = 58, formatter = value => `${fmt(100 * value, 1)}%` }) {
  const tones = palette();
  const total = segments.reduce((sum, part) => sum + part.value, 0) || 1;
  const left = 0;
  const width = WIDTH;
  let cursor = left;
  const children = [];
  segments.forEach((part) => {
    const span = Math.max(0, (part.value / total) * width);
    const rect = svgNode("rect", {
      x: cursor, y: 10, width: Math.max(0, span - 2), height: 26, rx: 4,
      fill: part.color, stroke: tones.surface, "stroke-width": 2,
      tabindex: 0, role: "img",
      "aria-label": `${part.label}: ${formatter(part.value / total)}`,
    });
    children.push(withTip(rect, `<strong>${part.label}</strong><br>${formatter(part.value / total)}`));
    if (span > 90) {
      children.push(svgNode("text", {
        x: cursor + span / 2 - 1, y: 52, "text-anchor": "middle",
        class: "axis-text strong", text: `${part.label} · ${formatter(part.value / total)}`,
      }));
    }
    cursor += span;
  });
  return frame(children, height);
}

/** Mini bars for one factor vector, inline in a table cell. */
export function coordinateBars({ values, bound, color, height = 18 }) {
  const tones = palette();
  const width = 92;
  const slot = width / values.length;
  const middle = height / 2;
  const children = [svgNode("line", {
    x1: 0, x2: width, y1: middle, y2: middle, stroke: tones.grid, "stroke-width": 1,
  })];
  values.forEach((value, index) => {
    const span = (Math.abs(value) / bound) * (height / 2 - 2);
    children.push(svgNode("rect", {
      x: index * slot + 2, y: value >= 0 ? middle - span : middle,
      width: slot - 4, height: Math.max(1.5, span), rx: 2, fill: color,
    }));
  });
  const node = svgNode("svg", {
    viewBox: `0 0 ${width} ${height}`, width, height, class: "mini", "aria-hidden": "true",
  }, children);
  return node;
}

/* -------------------------------------------------------------- line charts */

export function lineChart({
  series, height = 280, xLabel = "", yLabel = "", logX = false, logY = false,
  formatter = value => fmt(value, 3), xFormatter = value => fmt(value, 0), reference,
}) {
  const tones = palette();
  const left = 62;
  const right = 18;
  const top = 36;
  const bottom = 48;
  const points = series.flatMap(entry => entry.points);
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y).concat(reference ? reference.points.map(p => p.y) : []);
  const project = (value, low, high, isLog) => {
    if (!isLog) return (value - low) / ((high - low) || 1);
    return (Math.log(value) - Math.log(low)) / ((Math.log(high) - Math.log(low)) || 1);
  };
  const xLow = Math.min(...xs);
  const xHigh = Math.max(...xs);
  const yLow = logY ? Math.min(...ys) : Math.min(0, ...ys);
  const yHigh = Math.max(...ys);
  const pad = (yHigh - yLow) * 0.08 || 0.1;
  const xAt = value => left + project(value, xLow, xHigh, logX) * (WIDTH - left - right);
  const yAt = value => top + (1 - project(value, logY ? yLow : yLow - pad, yHigh + pad, logY))
    * (height - top - bottom);
  const children = [];
  const yTicks = (logY
    ? [yLow, Math.sqrt(yLow * yHigh), yHigh]
    : niceTicks(yLow - pad, yHigh + pad, 4))
    .filter(tick => tick >= (logY ? yLow : yLow - pad) - 1e-12
      && tick <= (logY ? yHigh : yHigh + pad) + 1e-12);
  for (const tick of yTicks) {
    children.push(svgNode("line", {
      x1: left, x2: WIDTH - right, y1: yAt(tick), y2: yAt(tick),
      stroke: tones.grid, "stroke-width": 1, "stroke-dasharray": "2 4",
    }));
    children.push(svgNode("text", {
      x: left - 8, y: yAt(tick) + 4, "text-anchor": "end", class: "axis-text",
      text: formatter(tick),
    }));
  }
  for (const value of [...new Set(xs)].sort((a, b) => a - b)) {
    children.push(svgNode("text", {
      x: xAt(value), y: height - bottom + 20, "text-anchor": "middle",
      class: "axis-text", text: xFormatter(value),
    }));
  }
  if (reference) {
    children.push(svgNode("path", {
      d: reference.points.map((point, index) =>
        `${index === 0 ? "M" : "L"}${xAt(point.x)},${yAt(point.y)}`).join(" "),
      fill: "none", stroke: tones.faint, "stroke-width": 2, "stroke-dasharray": "5 5",
    }));
    const last = reference.points[reference.points.length - 1];
    children.push(svgNode("text", {
      x: xAt(last.x) - 4, y: yAt(last.y) - 8, "text-anchor": "end",
      class: "axis-text", text: reference.label,
    }));
  }
  for (const entry of series) {
    children.push(svgNode("path", {
      d: entry.points.map((point, index) =>
        `${index === 0 ? "M" : "L"}${xAt(point.x)},${yAt(point.y)}`).join(" "),
      fill: "none", stroke: entry.color, "stroke-width": 2,
      "stroke-dasharray": entry.dashed ? "6 4" : "", "stroke-linecap": "round",
    }));
    for (const point of entry.points) {
      if (point.spread) {
        children.push(svgNode("line", {
          x1: xAt(point.x), x2: xAt(point.x),
          y1: yAt(Math.max(yLow, point.y - point.spread)),
          y2: yAt(point.y + point.spread),
          stroke: entry.color, "stroke-width": 1.5, opacity: 0.75,
        }));
      }
      const marker = svgNode("circle", {
        cx: xAt(point.x), cy: yAt(point.y), r: 5, fill: entry.color,
        stroke: tones.surface, "stroke-width": 2, tabindex: 0, role: "img",
        "aria-label": `${entry.label}, ${xFormatter(point.x)}: ${formatter(point.y)}`,
      });
      children.push(withTip(marker,
        `<strong>${entry.label}</strong><br>${xLabel} ${xFormatter(point.x)}<br>${formatter(point.y)}`
        + (point.spread ? `<br>standard error ${formatter(point.spread)}` : "")));
    }
  }
  children.push(svgNode("text", {
    x: (WIDTH + left) / 2, y: height - 8, "text-anchor": "middle", class: "axis-text", text: xLabel,
  }));
  if (yLabel) {
    children.push(svgNode("text", { x: 2, y: 12, class: "axis-text", text: yLabel }));
  }
  return frame(children, height);
}

/* ------------------------------------------------------- the dominant plane */

/**
 * Items in the leading plane of the advantage flow. x beats z exactly when z
 * lies counter-clockwise of x within half a turn, so a set of points spanning
 * more than a half-plane is a cycle made visible.
 */
export function planeChart({ points, labels, spread, wraps, height = 420, explained }) {
  const tones = palette();
  const WIDTH = 520;
  const size = Math.min(WIDTH, height);
  const cx = WIDTH / 2;
  const cy = height / 2 + 6;
  const radius = size / 2 - 76;
  const longest = Math.max(1e-9, ...points.map(point => point.radius));
  const place = point => ({
    x: cx + (point.x / longest) * radius,
    y: cy - (point.y / longest) * radius,
  });
  const children = [
    svgNode("circle", {
      cx, cy, r: radius, fill: "none", stroke: tones.grid, "stroke-width": 1,
      "stroke-dasharray": "3 5",
    }),
    svgNode("line", { x1: cx - radius, x2: cx + radius, y1: cy, y2: cy, stroke: tones.grid }),
    svgNode("line", { x1: cx, x2: cx, y1: cy - radius, y2: cy + radius, stroke: tones.grid }),
  ];
  if (Number.isFinite(spread) && spread > 0) {
    const angles = points
      .filter(point => point.radius > 1e-9)
      .map(point => (point.angle + 2 * Math.PI) % (2 * Math.PI))
      .sort((a, b) => a - b);
    let gapStart = angles[angles.length - 1];
    let widest = angles[0] + 2 * Math.PI - gapStart;
    for (let index = 1; index < angles.length; index += 1) {
      if (angles[index] - angles[index - 1] > widest) {
        widest = angles[index] - angles[index - 1];
        gapStart = angles[index - 1];
      }
    }
    const start = gapStart + widest;
    const inner = radius * 0.34;
    const from = { x: cx + inner * Math.cos(start), y: cy - inner * Math.sin(start) };
    const to = { x: cx + inner * Math.cos(start + spread), y: cy - inner * Math.sin(start + spread) };
    children.push(svgNode("path", {
      d: `M${cx},${cy} L${from.x},${from.y} A${inner},${inner} 0 ${spread > Math.PI ? 1 : 0} 0 ${to.x},${to.y} Z`,
      fill: wraps ? tones.status.alert : tones.series.context, opacity: 0.12,
    }));
    children.push(svgNode("text", {
      x: cx, y: cy + 5, "text-anchor": "middle", class: "value-text strong",
      text: `${fmt((spread * 180) / Math.PI, 0)}°`,
    }));
  }
  const placements = [];
  points.forEach((point, index) => {
    const spot = place(point);
    children.push(svgNode("line", {
      x1: cx, y1: cy, x2: spot.x, y2: spot.y, stroke: tones.faint, "stroke-width": 1,
    }));
    const marker = svgNode("circle", {
      cx: spot.x, cy: spot.y, r: 7, fill: tones.series.target,
      stroke: tones.surface, "stroke-width": 2, tabindex: 0, role: "img",
      "aria-label": `${labels[index]} at ${fmt((((point.angle + 2 * Math.PI) % (2 * Math.PI)) * 180) / Math.PI, 0)} degrees`,
    });
    children.push(withTip(marker, `<strong>${labels[index]}</strong><br>`
      + `angle ${fmt((((point.angle + 2 * Math.PI) % (2 * Math.PI)) * 180) / Math.PI, 0)}°`
      + `<br>reach ${fmt(point.radius / longest, 2)}`));
    const reach = Math.hypot(spot.x - cx, spot.y - cy) || 1;
    const out = (reach + 16) / reach;
    placements.push({
      x: cx + (spot.x - cx) * out + (spot.x > cx ? 4 : -4),
      y: cy + (spot.y - cy) * out + 4,
      right: spot.x > cx,
      text: labels[index],
    });
  });
  // Items close together in angle would otherwise print their names on top of
  // one another; names are nudged apart vertically, side by side.
  for (const side of [true, false]) {
    const column = placements.filter(entry => entry.right === side).sort((a, b) => a.y - b.y);
    for (let index = 1; index < column.length; index += 1) {
      const gap = column[index].y - column[index - 1].y;
      if (gap < 15) column[index].y = column[index - 1].y + 15;
    }
  }
  for (const entry of placements) {
    children.push(svgNode("text", {
      x: entry.x, y: entry.y, "text-anchor": entry.right ? "start" : "end",
      class: "axis-text strong", text: entry.text,
    }));
  }
  if (Number.isFinite(explained)) {
    children.push(svgNode("text", {
      x: 4, y: 14, class: "axis-text",
      text: `leading plane holds ${fmt(100 * explained, 0)}% of the flow`,
    }));
  }
  return frame(children, height, WIDTH);
}

/* --------------------------------------------------------- tournament graph */

/** The majority tournament: one arrow per pair, cycles called out by name. */
export function tournamentChart({ labels, edges, cycleEdges = new Set(), height = 380 }) {
  const tones = palette();
  const WIDTH = 520;
  const n = labels.length;
  const cx = WIDTH / 2;
  const cy = height / 2;
  const radius = Math.min(WIDTH, height) / 2 - 76;
  const at = index => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / n;
    return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle), angle };
  };
  const children = [svgNode("defs", {}, [
    marker("arrow", tones.muted), marker("arrow-cycle", tones.status.alert),
  ])];
  const strongest = Math.max(0.05, ...edges.map(edge => edge.advantage));
  for (const edge of edges) {
    const from = at(edge.from);
    const to = at(edge.to);
    const inCycle = cycleEdges.has(`${edge.from}>${edge.to}`);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const start = { x: from.x + (dx / length) * 20, y: from.y + (dy / length) * 20 };
    const end = { x: to.x - (dx / length) * 24, y: to.y - (dy / length) * 24 };
    const weight = 1 + 2.6 * (edge.advantage / strongest);
    const line = svgNode("line", {
      x1: start.x, y1: start.y, x2: end.x, y2: end.y,
      stroke: inCycle ? tones.status.alert : tones.muted,
      "stroke-width": inCycle ? weight + 0.8 : weight,
      "stroke-dasharray": edge.advantage < 0.02 ? "3 3" : "",
      "marker-end": `url(#${inCycle ? "arrow-cycle" : "arrow"})`,
      tabindex: 0, role: "img",
      "aria-label": `${labels[edge.from]} beats ${labels[edge.to]} with probability ${fmt(edge.probability, 2)}`,
    });
    children.push(withTip(line, `<strong>${labels[edge.from]} → ${labels[edge.to]}</strong><br>`
      + `P(${labels[edge.from]} wins) = ${fmt(edge.probability, 3)}<br>`
      + `advantage ${fmt(edge.advantage, 3)}${inCycle ? "<br>on a cycle" : ""}`));
  }
  labels.forEach((label, index) => {
    const spot = at(index);
    children.push(svgNode("circle", {
      cx: spot.x, cy: spot.y, r: 19, fill: tones.surface,
      stroke: tones.series.target, "stroke-width": 2,
    }));
    children.push(svgNode("text", {
      x: spot.x, y: spot.y + 5, "text-anchor": "middle", class: "node-text",
      text: label.length <= 4 ? label : label.slice(0, 3),
    }));
    if (label.length > 4) {
      const out = (radius + 32) / radius;
      const labelX = cx + (spot.x - cx) * out;
      const labelY = cy + (spot.y - cy) * out;
      children.push(svgNode("text", {
        x: labelX, y: labelY + (Math.abs(spot.x - cx) < 8 ? (spot.y > cy ? 12 : -4) : 4),
        "text-anchor": Math.abs(spot.x - cx) < 8 ? "middle" : (spot.x > cx ? "start" : "end"),
        class: "axis-text strong", text: label,
      }));
    }
  });
  return frame(children, height, WIDTH);
}

function marker(id, color) {
  return svgNode("marker", {
    id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6,
    orient: "auto-start-reverse",
  }, svgNode("path", { d: "M0,0 L10,5 L0,10 z", fill: color }));
}

/* ------------------------------------------------------------------- frames */

function frame(children, height, width = WIDTH) {
  return svgNode("svg", {
    viewBox: `0 0 ${width} ${height}`, class: "plot",
    preserveAspectRatio: "xMidYMid meet", role: "group",
  }, children);
}

export function statTile({ label, value, note, tone = "" }) {
  return el("div", { class: `tile ${tone}` }, [
    el("p", { class: "tile-label", text: label }),
    el("p", { class: "tile-value", html: value }),
    note ? el("p", { class: "tile-note", html: note }) : null,
  ]);
}

export function verdict({ state, title, detail }) {
  return el("div", { class: `verdict ${state}` }, [
    el("span", { class: "verdict-mark", "aria-hidden": "true", text: state === "ok" ? "✓" : state === "warn" ? "!" : "✕" }),
    el("div", {}, [
      el("p", { class: "verdict-title", html: title }),
      detail ? el("p", { class: "verdict-detail", html: detail }) : null,
    ]),
  ]);
}

export { WIDTH };
