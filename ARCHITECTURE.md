# Code walkthrough

What each module does, what it receives, and why the pieces are arranged this
way. The mathematics is stated separately in [MATH.md](MATH.md); this file is
about the code. Start with the [README](README.md) if you want to use the lab
rather than change it.

## The shape of it

Plain ES modules, loaded by the browser, with no build step, no framework and
no runtime dependency. A fit runs in a Web Worker so the interface stays
responsive. Every figure is SVG written by hand.

```
index.html          five workbenches, one <main>, nothing precomputed
assets/styles.css   the whole visual system, one file
src/
  num.js            seeded RNG, softmax, a linear solver, power iteration
  model.js          the CDM itself: scores, probabilities, advantages
  transitivity.js   Hodge split, curls, cycles, the plane, the three conditions
  factorize.js      fitting target/context vectors to a known matrix
  presets.js        the named starting points
  data.js           menu sampling, simulated worlds, splits, CSV reading
  estimate.js       fitting a model to observed choices
  worker.js         runs a fit off the interface thread
  palette.js        colour, as reserved roles
  chart.js          every figure type, in SVG
  views/            one module per workbench, each a pure render function
  app.js            state, routing, the worker's life cycle
tests/              node:test, no dependencies
```

Dependencies run one way: `views` and `app` import from the computation
modules, never the reverse. `chart.js` imports `palette.js` and knows nothing
about choice models. No module writes to the DOM except the views, `chart.js`
and `app.js`.

## Three questions, kept apart

Conflating these is the usual way to fool yourself with a choice model, so they
are separate code paths and separate views.

| View | Given | Computed | Question |
| --- | --- | --- | --- |
| Model | a matrix you wrote | factors, reconstruction, off-diagonal RMSE | how small a rank describes *this matrix*? |
| Context, Transitivity | the same matrix | odds shifts, advantages, the Hodge split | how does *this model* behave? |
| Recovery | menus and winners | parameters by likelihood, train/validation/test loss | what can be learned from *data alone*? |
| Worked example | six fixed choices, fixed factors | arithmetic | what do the formulas do, by hand? |

A small reconstruction error in the first row is not evidence of anything in
the third. The interface says so where the two could be confused.

## State

One plain object in `app.js`, rebuilt into the DOM on every change. There is no
diffing and no observable; at this size, replacing `<main>` is both simpler and
fast enough.

| Field | Holds |
| --- | --- |
| `view` | which workbench, mirrored in the URL fragment |
| `presetId` | the preset in force, or `null` once the matrix is edited |
| `items`, `matrix` | the model everything but Recovery reads |
| `rank`, `selectedCell` | Model view's rank choice and inspected entry |
| `menu`, `oddsX`, `oddsY` | Context view's menu and the contest on display |
| `exampleRank`, `exampleObservation` | Worked example's position |
| `recovery` | the Recovery form, the worker, and the last result |

Views are functions of that object: `render(state, actions) → Element`. They
read, they never write. Every mutation goes through an entry in `actions`,
which ends by calling `render()`.

## The worker contract

`app.js` posts `{ task, config }` and receives one of three messages:

```
{ type: "progress", progress }   a number in [0,1]
{ type: "result",   result }     the full run, structured for rendering and CSV
{ type: "error",    message }
```

The worker is created per run and terminated on completion, failure or cancel,
so a cancelled fit leaves nothing behind. Progress updates patch the progress
bar in place rather than re-rendering the view, because a re-render mid-run
would discard focus.

## Function reference

### `src/num.js`

| Name | Responsibility |
| --- | --- |
| `seededRandom(seed)` | Linear congruential stream. Everything random in the lab comes from here, so a seed plus the controls determines a run. |
| `normal(random)` | Box–Muller, for simulated parameters and factor starts. |
| `softmax`, `logistic` | Stable: the maximum is removed before exponentiating. |
| `solveLinear(A, b)` | Gauss–Jordan with partial pivoting; throws on a near-singular pivot rather than returning nonsense. |
| `leadingEigenvector(op, n)` | Power iteration on a symmetric PSD operator given only as `v ↦ Mv`, with a deterministic start. |
| `fmt`, `fmtSigned` | Display rounding only. Calculations keep full precision. |

### `src/model.js`

| Name | Responsibility |
| --- | --- |
| `interactionFromFactors(T, C)` | `U = TCᵀ` with the unused diagonal written as zero. |
| `menuScores`, `menuProbabilities` | §1 of MATH.md, directly. |
| `advantageMatrix(U)` | `A = U − Uᵀ`: all that a pair can see. |
| `symmetricPart(U)` | The complement, invisible in pairs. |
| `pairwiseWinMatrix(U)` | `σ(A)`, with ½ written on the diagonal by convention. |
| `centerOffDiagonal`, `centeredOffDiagonalRMSE` | Recovery error, after removing the one unidentified constant. |
| `logOddsShift(U, x, y, z)` | `U[x][z] − U[y][z]`: the entire context effect. |
| `iiaDeviation(U)` | The worst such shift, and which triple achieves it. |
| `evaluateMatrix(U, rows)` | Mean NLL and top-1 accuracy. |

### `src/transitivity.js`

| Name | Responsibility |
| --- | --- |
| `hodgeSplit(A)` | Potential, gradient part, cyclic part, the energy split and `κ`. The potential is the closed form, not a solve. |
| `triangleCurls(A)` | Every signed triangle sum, largest first. |
| `threeCycles(A)` | Loops in the majority tournament, each with its curl. |
| `stochasticTransitivity(P)` | The three conditions, their violating triples and the worst case of each. |
| `rankings(A, P)` | Borda `θ`, Copeland counts, the Condorcet winner, and whether the two orders agree. |
| `preferencePlane(A)` | The leading plane, its coordinates, the share of flow it holds, and the angular spread. |
| `transitivityReport(U)` | One call for the whole view. |

### `src/factorize.js`

`alternatingLeastSquares` fits one rank from one start; `exactFactorization`
builds the rank `n−1` solution in closed form; `factorAtAllRanks` runs the
sweep, keeping the best of several fixed seeds per rank and padding a
lower-rank solution if a higher rank lands somewhere worse. `cellBreakdown`
produces the per-coordinate terms behind one entry, for the inspector.

### `src/data.js`

`sampleMenu` implements the three menu schemes. `makeTruth` builds a simulated
world (logit, low-rank, or full). `generateChoices` draws menus and winners and
hands back truth, rows and splits together. `splitRows` does the seeded shuffle
and the 70 / 15 / 15 cut. `parseChoiceCSV` is deliberately strict: it refuses a
file it cannot be sure of, with a message naming the line, rather than guessing
at a column layout.

### `src/estimate.js`

`fitModel` is the optimiser; `runComparison` is the protocol around it, and
`runScaling` the sample-size study. `modelMatrix` turns stored parameters back
into an interaction matrix. The hyperparameters live in one exported `SETTINGS`
object so a reader can see all of them at once, and the comment above it
records why stopping is decided on the training objective and why the ridge
penalty is divided by the training size. Both of those were wrong in an earlier
version of this file, in ways that quietly understated what the estimator could
recover; the comments stay so the mistakes are not reintroduced.

### `src/chart.js` and `src/palette.js`

`palette.js` defines colour as reserved roles — target, context, logit, truth,
alert — in both themes, plus one diverging scale for signed interaction values
and one single-hue scale for magnitudes. Nothing else may use those two scales.
The categorical set was checked for lightness, chroma, colour-vision separation
and contrast against both chart surfaces.

`chart.js` holds the house rules so each caller does not have to: thin marks,
rounded data ends, a two-pixel gap between neighbouring fills, recessive grids,
a legend whenever two or more series share a frame, selective direct labels
rather than a number on every mark, and a hover read-out on anything with
marks. Figures that could mislead are drawn as a different form instead — mean
log-likelihoods differ in the third decimal, so they are dots on a truncated
scale rather than bars, which would have to truncate their own baseline. Every
figure can show its numbers as a table.

Charts are drawn in a fixed coordinate system and scale to their container,
with a minimum width so that on a narrow screen they scroll sideways inside
their card rather than shrinking their labels out of legibility.

## Tests

```
npm test
```

`tests/core.test.js` covers the model and the transitivity mathematics:
normalisation, the direction of the index, that pairs see only the skew part,
that a symmetric term moves a triple but not a pair, the two submodels of §2,
orthogonality and the energy identity of the Hodge split, that the potential is
the least-squares Bradley–Terry fit, and that the plane reproduces a rank-two
flow exactly.

`tests/lab.test.js` covers the rest: the exact rank `n−1` construction at four
sizes, monotonicity of the rank sweep, that each preset still shows the
property it exists to show, the sampling schemes, the split, reproducibility
from a seed, seven ways the CSV parser must refuse a file, that the logit
recovers the utilities it was generated from, that a fit reaches a likelihood
at least as high as the truth's, that regularisation fades as observations
arrive, that the test split is used exactly once, and that the worked example
still prints the numbers written in the notes.

The suite takes about half a minute, most of it in the fitting tests, which are
there precisely because they are the ones that catch a silently under-converged
optimiser.

What the tests do not do: they do not check layout, and they do not prove
convergence of anything. Several claims the interface used to make were simply
wrong and were caught by reading them, not by running them.

## Where to make a change

| Goal | Edit | Then check |
| --- | --- | --- |
| Add a starting point | `PRESETS` in `src/presets.js` | the preset test in `tests/lab.test.js` |
| Change the worked example | `NOTE_FACTORS` / `NOTE_OBSERVATIONS` in `src/views/example.js` | the expected numbers in `tests/lab.test.js` and the table in that view |
| Add a diagnostic | `src/transitivity.js`, then the view | `tests/core.test.js` |
| Change the optimiser | `SETTINGS` in `src/estimate.js` | the convergence and regularisation tests, and the stated values in MATH.md §7 |
| Add a figure type | `src/chart.js` | the house rules above, and both themes |
| Change a colour | `src/palette.js` only | contrast in both themes; never hard-code a colour in a view |
