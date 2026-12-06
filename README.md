# Context Lab

**A browser lab for the low-rank context-dependent random utility model.**
Write down an interaction matrix, watch a menu change a contest it has no
business changing, split the pairwise behaviour into the ranking it contains
and the cycles it does not, and then hide the matrix and see how much of it
comes back from choices alone.

[**Open the lab**](https://rbhdsks.github.io/Lowrankcdmexplorer/) ·
[Mathematical notes](MATH.md) · [Code walkthrough](ARCHITECTURE.md)

Everything runs in the browser. No server, no account, no key, no build step,
no runtime dependency, and any file you load stays on your machine.

---

## The idea it is built around

A context-dependent model (CDM) stores one number per **ordered** pair:
`U[x][z]` is what item `z`, merely by being on the menu, does to item `x`.
Scores add up those effects and a softmax turns them into choices.

Two questions follow, and they are usually run together when they should not
be:

**Does a rival change a contest it is not part of?** Adding `z` to a menu
multiplies the odds of `x` against `y` by exactly `exp(U[x][z] − U[y][z])`. A
logit model is the special case where that factor is always one.

**Can the pairs be ranked at all?** A two-item menu sees only the difference
`A = U − Uᵀ`. Read as a flow on the complete graph, `A` splits uniquely and
orthogonally into a gradient and a circulating remainder — and the gradient
part *is* a Bradley–Terry model. So

> **a low-rank CDM is a Bradley–Terry ranking plus curvature that no ranking
> can hold**, and the split says exactly how much of each.

Rank one is already enough to break transitivity. The two questions are also
independent: the lab ships a preset whose pairs are perfectly Bradley–Terry
and whose menus still break the independence axiom badly.

---

## The five workbenches

| | What you do | What it answers |
| --- | --- | --- |
| **Model** | Edit the interaction matrix; pick a rank; inspect any entry's dot product. | How few coordinates per item describe these interactions? |
| **Context** | Build a menu, pick two items, add a third. | Who changes a contest they are not in, and by how much? |
| **Transitivity** | Read the tournament, the dominant plane, the triangle sums and the three stochastic transitivity conditions. | Is there a ranking here at all, and how much of the behaviour is circulation? |
| **Recovery** | Simulate a world or load your own choices; fit a logit, several ranks and a full CDM on one split. | What can actually be learned from winners alone? |
| **Worked example** | Step through six toy choices at ranks one to three. | What do the formulas do, by hand? |

Five presets isolate one property each: a rock–paper–scissors loop from rank
one; a plain ranking where the independence axiom holds exactly; a similar
rival that breaks independence while leaving every pair Bradley–Terry; a
ranking with a loop underneath it; and the chai–coffee–juice example from the
project notes.

---

## Run it locally

ES modules and a Web Worker need to be served over HTTP rather than opened
from the file system.

```bash
git clone https://github.com/rbhdsks/Lowrankcdmexplorer.git
cd Lowrankcdmexplorer
python3 -m http.server 8000
```

Then open <http://localhost:8000/>. Use `#model`, `#context`, `#transitivity`,
`#recovery` or `#example` to land on a particular workbench.

### Tests

```bash
npm test     # node:test, no dependencies, about 30 seconds
```

34 tests, most of them checks on the mathematics rather than on the interface:
the Hodge split's orthogonality and energy identity, the closed form for the
potential, that the dominant plane reproduces a rank-two flow exactly, that
rank `n−1` factors any matrix exactly, that each preset still shows the
property it exists to show, seven ways the CSV parser must refuse a file, and —
the ones that earn their runtime — that the optimiser reaches a likelihood at
least as high as the truth's and that its regularisation fades as observations
arrive.

### Deployment

`.github/workflows/pages.yml` runs the tests and publishes the repository to
GitHub Pages on every push to `main`. There is nothing to build: the files that
are committed are the files that are served.

---

## Bring your own choices

In the Recovery view, choose *A file of my own*. Two columns exactly, items
within a menu separated by `|`:

```csv
menu,chosen
Chai|Coffee,Chai
Chai|Coffee,Coffee
Chai|Coffee|Juice,Coffee
```

`examples/sample_choices.csv` in this repository is a working file to try it
with: 900 choices over four drinks, simulated from a context model.

Between 60 and 20,000 rows, 3 to 10 distinct items, under 2 MB. Every chosen
item must appear in its own menu. The parser refuses a file it cannot be sure
of and names the offending line rather than guessing. Nothing is uploaded: the
file is read in your browser.

---

## How to read the numbers

- **Reconstruction RMSE** (Model) says how well a rank describes a matrix you
  supplied. It is not a statement about prediction. Rank `n−1` always reaches
  zero because the diagonal is unused and therefore free.
- **Validation loss** chooses the rank. **Test loss** is touched once,
  afterwards, and only for the models that were selected or are baselines. A
  rank that lost the selection has no claim on the test split and is reported
  without a test number.
- **Recovery error** is measured after removing each matrix's own off-diagonal
  mean, because adding the same constant to every interaction shifts every
  score on a menu equally and changes no probability at all. It answers a
  different question from test loss, and a misspecified rank can sit closer to
  the truth while predicting worse.
- **Cyclic share** is zero for a logit by construction, and a fitted CDM tends
  to overstate it on small samples, because noise in the estimated advantages
  has no reason to be a gradient.
- **Pairs only** is there to expose an identifiability limit, not as a
  recommended design: pairwise menus cannot see the symmetric part of `U` at
  all.
- The default seed is `20260831`. The same seed and controls reproduce a run
  exactly.

If the optimiser detects that the likelihood has no finite maximum — some item
winning every contest it appears in, or a pair that never meets — the lab says
so rather than printing the last values it happened to reach.

---

## Scope, and what this is not

This is an independent teaching companion to the context-dependent random
utility model of Seshadri, Peysakhovich and Ugander,
[*Discovering Context Effects from Raw Choice Data*](https://proceedings.mlr.press/v97/seshadri19a.html)
(ICML 2019). It explains that model; it does not claim it.

It bundles none of that paper's datasets, preprocessing, baselines or repeated
trial protocol, and reproduces none of its published figures or numbers. Its
experiments are browser-scale — a handful of items, a few thousand choices, a
few seeds — and a single run is an illustration, not an empirical finding. The
sample-size study draws a `1/m` reference line to show what that rate would
look like; it does not demonstrate one.

The reading of the pairwise part as a Hodge decomposition follows the standard
treatment of ranking from pairwise comparisons; applying it to a fitted CDM,
and the plane picture that goes with it, is this lab's own framing and should
be read as such.

---

## How this was made

The code was written with substantial help from an AI assistant, working from
my specification and iterated against the mathematics in
[MATH.md](MATH.md) — which is stated independently of the code precisely so the
two can be checked against each other rather than taken on faith.

That does not make any of it correct. Two of the estimator's defaults were
wrong in an earlier draft, in ways no test was watching for: it stopped on
validation noise long before the optimiser converged, and its ridge penalty
never shrank with the sample size, so parameter recovery sat on a bias floor
that no amount of data could clear. Both were found by checking a fit against
the likelihood of the matrix that generated the data, and both now have tests.

**If something here looks wrong to you, it may well be.** Please open an issue
— about the mathematics, the wording or the teaching alike. Confusing wording
counts as a bug.

---

## Credits

Built by **Nitesh Kumar Shah**, M.Tech in Data Science and Artificial
Intelligence, IIT Madras.

The chai–coffee–juice worked example, its six observations and its starting
factor values come from project notes written under the supervision of
**Prof. Suryanarayana Sankagiri**, IIT Madras. Those are illustrative numbers,
not fitted parameters.

MIT licensed — see [LICENSE](LICENSE). Use it, change it, teach with it.
