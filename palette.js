/**
 * Colour, as a set of reserved roles rather than a box of crayons.
 *
 *   target  / rank-r estimate   violet
 *   context / full estimate     teal
 *   logit baseline              ochre
 *   truth                       ink, always dashed
 *   cyclic structure, violated conditions   alert red, always with a label
 *
 * Two scales, and nothing else may use them: a diverging violet-ochre scale for
 * signed interaction values, and a one-hue teal scale for magnitudes such as a
 * win probability. Both modes were checked against the chart surface for
 * lightness, chroma, colour-vision separation and contrast.
 */

const LIGHT = {
  surface: "#fffdf9",
  series: { target: "#5b43c9", context: "#00897b", logit: "#b07f00" },
  ink: "#211d17",
  muted: "#6d6558",
  faint: "#9a9183",
  grid: "#e7e1d4",
  status: { alert: "#bc2231", ok: "#1b7a53", warn: "#9a6508" },
  neutral: "#efeade",
  positive: ["#ded7f8", "#b6a7ec", "#8a74dd", "#5b43c9", "#3f2a9c"],
  negative: ["#f7e8c6", "#e9cb7c", "#d0a52e", "#a87c00", "#7d5c00"],
  sequential: ["#eaf5f2", "#c3e3dc", "#8ccabe", "#3ba494", "#00897b", "#056158"],
};

const DARK = {
  surface: "#1c1d22",
  series: { target: "#9280ea", context: "#1fa895", logit: "#bf9015" },
  ink: "#f2efe8",
  muted: "#a7a096",
  faint: "#7c766c",
  grid: "#33343c",
  status: { alert: "#f2767f", ok: "#35b07c", warn: "#d59a28" },
  neutral: "#2e2f37",
  positive: ["#332d5e", "#453a92", "#5f4fc0", "#8674e0", "#a697f2"],
  negative: ["#3a3118", "#5d4a13", "#8a6a0f", "#bf9015", "#d9ae3c"],
  sequential: ["#1d3732", "#1f4f47", "#1a6d62", "#15897a", "#2aa796", "#63c3b4"],
};

export function palette() {
  return document.documentElement.dataset.theme === "dark" ? DARK : LIGHT;
}

function mix(from, to, amount) {
  const read = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  const [r1, g1, b1] = read(from);
  const [r2, g2, b2] = read(to);
  const channel = (a, b) => Math.round(a + (b - a) * amount).toString(16).padStart(2, "0");
  return `#${channel(r1, r2)}${channel(g1, g2)}${channel(b1, b2)}`;
}

function rampColor(stops, position) {
  if (stops.length === 1) return stops[0];
  const scaled = Math.min(0.999999, Math.max(0, position)) * (stops.length - 1);
  const index = Math.floor(scaled);
  return mix(stops[index], stops[index + 1], scaled - index);
}

/** Signed values: ochre below zero, violet above, neutral at zero. */
export function divergingColor(value, limit) {
  const tones = palette();
  if (!Number.isFinite(value) || limit <= 0) return tones.neutral;
  const position = Math.min(1, Math.abs(value) / limit);
  if (position < 0.02) return tones.neutral;
  const stops = [tones.neutral, ...(value > 0 ? tones.positive : tones.negative)];
  return rampColor(stops, position);
}

/** Magnitudes in [low, high]: one hue, light to dark. */
export function sequentialColor(value, low = 0, high = 1) {
  const tones = palette();
  if (!Number.isFinite(value)) return tones.neutral;
  const span = high - low || 1;
  return rampColor(tones.sequential, (value - low) / span);
}

/** Enough contrast to put text on a filled cell. */
export function readableOn(background) {
  const [r, g, b] = [1, 3, 5].map(index => parseInt(background.slice(index, index + 2), 16) / 255);
  const channel = c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  return luminance > 0.45 ? "#211d17" : "#fffdf9";
}
