# Mathematical notes

This file states the mathematics the lab implements, independently of the code,
so that the two can be checked against each other line by line rather than
taken on faith. Where the interface makes a claim, the claim is here with its
argument; where the code computes something, it is computing one of these
expressions.

Notation: items are indexed `1..n`. A **menu** `S` is a subset of at least two
items. `U` is the interaction matrix, `U[x][z]` the effect of **context item z**
on **target item x**. The diagonal is never used.

---

## 1. The model

A context-dependent random utility model (CDM) scores each item by adding up
what every other item on the menu does to it:

$$
s_x(S)=\sum_{z\in S\setminus\{x\}}U_{xz},
\qquad
P(x\mid S)=\frac{e^{s_x(S)}}{\sum_{y\in S}e^{s_y(S)}} .
$$

The direction of the index matters: `U[x][z]` is not `U[z][x]`. Because `x` is
never in `S \ {x}`, the diagonal plays no part; the code stores zeros there and
the display strikes it out.

The **low-rank** construction gives each item a target vector and a context
vector of length `r` and sets

$$
U_{xz}=\langle t_x,c_z\rangle,\qquad T,C\in\mathbb{R}^{n\times r} .
$$

The product `TCᵀ` has rank at most `r`. Masking its diagonal can change the
ordinary matrix rank, so "rank `r`" always refers to the factorisation, not to
the rank of the displayed array.

**Factors are not identified.** For any invertible `M`, replacing `T` by `TM`
and `C` by `C M^{-ᵀ}` leaves every entry of `U` unchanged. Read products, not
coordinates.

---

## 2. What a menu can change

Let `x` and `y` both be on the menu and let `z` join it. Their scores each gain
one term, so

$$
\frac{P(x\mid S\cup\{z\})}{P(y\mid S\cup\{z\})}
=\frac{P(x\mid S)}{P(y\mid S)}\cdot e^{\,U_{xz}-U_{yz}} .
$$

That exponential is the whole of the model's context effect. Two consequences:

**Independence of irrelevant alternatives holds exactly if and only if every
column of `U` is constant.** If `U[x][z] = g_z` for all `x ≠ z`, then

$$
s_x(S)=\sum_{z\in S}g_z-g_x ,
$$

and the first term is shared by every item on the menu, so it cancels in the
softmax. The model is then a multinomial logit with utilities `θ_x = −g_x`, the
same at every menu size. Conversely a non-constant column `z` gives some pair
`x, y` with `U[x][z] ≠ U[y][z]`, and adding `z` moves their odds.

**Constant rows are a different submodel.** If `U[x][z] = θ_x` — the case the
low-rank construction reaches by giving every item the same context vector —
then `s_x(S) = (|S|−1)θ_x`. On menus of one fixed size that is a logit with a
rescaled utility, and on pairs it is exactly Bradley–Terry, but across menu
sizes the scaling acts as a temperature and the independence axiom fails. The
lab keeps the two cases apart because they are easy to confuse.

---

## 3. Pairs see only the skew part

For a two-item menu, `s_x = U[x][z]` and `s_z = U[z][x]`, so

$$
P(x\mid\{x,z\})=\sigma\!\left(A_{xz}\right),
\qquad A_{xz}:=U_{xz}-U_{zx},
$$

with `σ` the logistic function. `A` is skew-symmetric and is called the
**advantage matrix** here.

Everything about pairwise behaviour is a statement about `A`. The symmetric
part of `U` is invisible in pairs and is exactly what makes a menu of three
interesting. This is also the lab's sharpest identifiability statement:

- **Pairs only.** Adding any symmetric matrix to `U` changes no pairwise
  probability, so pairs-only data identify `A` and nothing else.
- **Pairs and triples.** Suppose a perturbation `D` leaves every probability
  unchanged, which requires `Σ_{z∈S∖x} D_{xz}` to be the same for every
  `x ∈ S`. Pairs force `D` symmetric. A triple `{x,y,z}` then forces
  `D_{xz} = D_{yz}`, so every column of `D` is constant; with symmetry that
  constant is the same for all columns. Hence `U` is identified up to **one
  global additive constant** on the off-diagonal entries.

That last freedom is real and harmless: adding `a` to every off-diagonal entry
adds `(|S|−1)a` to every score on the menu, which the softmax removes. Recovery
error is therefore always measured after subtracting each matrix's own
off-diagonal mean.

If the low-rank factorisation is in play, note that the diagonal of `TCᵀ − CTᵀ`
is zero in any case, so

$$
A = TC^{\mathsf T}-CT^{\mathsf T},\qquad \operatorname{rank}A\le 2r .
$$

---

## 4. Ranking and circulation: the Hodge split

Treat `A` as a flow on the edges of the complete graph `K_n`: the value on edge
`x → z` is `A[x][z]`, and reversing the edge negates it. Such a flow is a
**gradient** when there is a potential `θ` with

$$
A_{xz}=\theta_x-\theta_z \quad\text{for every pair,}
$$

which says precisely that `P(x | {x,z}) = σ(θ_x − θ_z)`: a Bradley–Terry model
with strengths `θ`.

The clique complex of `K_n` has no one-dimensional homology, so the harmonic
term of the Hodge decomposition vanishes and the edge space splits into two
orthogonal pieces:

$$
A = A^{\mathrm{grad}} + A^{\mathrm{cyc}},
\qquad
\langle A^{\mathrm{grad}},A^{\mathrm{cyc}}\rangle = 0 .
$$

**The potential has a closed form.** Minimising
`Σ_{x<z}(A_{xz} − θ_x + θ_z)²` over `θ` gives normal equations with the
Laplacian of `K_n`, which is `nI − J`; with `Σθ = 0` these collapse to

$$
\boxed{\;\theta_x=\frac1n\sum_{z}A_{xz}\;}
$$

— each item's **mean advantage**, a Borda score read in log-odds. No solver is
needed and the code uses none.

Orthogonality gives an exact energy split, and the lab reports the second share
as the **cyclic share**:

$$
\|A\|_F^2=\|A^{\mathrm{grad}}\|_F^2+\|A^{\mathrm{cyc}}\|_F^2,
\qquad
\kappa=\frac{\|A^{\mathrm{cyc}}\|_F^2}{\|A\|_F^2}\in[0,1] .
$$

**Curl.** For a triple, the signed sum around the triangle is

$$
\operatorname{curl}(x,y,z)=A_{xy}+A_{yz}+A_{zx} .
$$

A gradient contributes nothing to it, since the terms telescope. So the
following are equivalent, and this equivalence is what the Transitivity view is
built to display:

1. every triangle sum is zero;
2. `A` is a gradient;
3. the pairwise probabilities are exactly Bradley–Terry with strengths `θ`;
4. `κ = 0`.

And (3) implies strong stochastic transitivity: if `θ_x ≥ θ_y ≥ θ_z` then
`θ_x − θ_z ≥ max(θ_x − θ_y, θ_y − θ_z)`, and `σ` is increasing.

The converse of that last implication is false, which is why the lab checks the
three conditions separately rather than deducing them from `κ`.

---

## 5. The dominant plane

A skew matrix of rank two can be written `A = λ(uvᵀ − vuᵀ)` with `u, v`
orthonormal. Setting `p_x = (u_x, v_x)` gives

$$
A_{xz}=\lambda\,(u_xv_z-v_xu_z)=\lambda\cdot\operatorname{cross}(p_x,p_z)
=\lambda\,|p_x||p_z|\sin(\varphi_z-\varphi_x),
$$

so **x beats z exactly when z lies counter-clockwise of x within half a turn**,
and the margin grows with the angle between them and with how far out they sit.

For higher rank the leading plane is the top eigenvector `v₁` of
`AᵀA = −A²`, found by power iteration, with `u₁ = Av₁ / ‖Av₁‖` and
`λ = ‖Av₁‖`. Since `‖A‖_F² = 2 Σ λ_k²`, the leading plane accounts for
`2λ₁² / ‖A‖_F²` of the flow.

A gradient is the wedge of `θ` with the all-ones vector: `A = θ1ᵀ − 1θᵀ`, whose
plane has `u ∝ θ` and `v ∝ 1`. Every point then shares the same second
coordinate, the points lie on a straight line, all angles fit inside a
half-plane, and no cycle is possible. **Angular spread past 180° is the
geometric signature of a cycle**, exact when the leading plane holds all of the
flow and indicative otherwise.

Rank one is already enough to break transitivity: with `r = 1` the points are
`p_x = (t_x, c_x)` in the plane, and three items spread around the origin beat
each other in a loop.

---

## 6. Stochastic transitivity

For every ordered triple with `p_xy ≥ ½` and `p_yz ≥ ½`:

| condition | requirement on `p_xz` |
| --- | --- |
| weak | `≥ ½` |
| moderate | `≥ min(p_xy, p_yz)` |
| strong | `≥ max(p_xy, p_yz)` |

Strong implies moderate implies weak, so a model can satisfy the first and fail
the last two, and the lab reports all three with their violating triples. The
comparison is made with a tolerance of `1e-9` so that an exact tie is not
reported as a violation.

Alongside them: the **Condorcet winner** is an item that beats every other head
to head; **Copeland** counts those wins; **Borda** here is `θ`, the mean
advantage. With `κ = 0` these orders agree. They can disagree only when there
is circulation for them to disagree about.

---

## 7. Estimation

The data are rows `(S, y)`: the menu offered, and the item chosen. No vector or
interaction value appears in the data.

**Objective.** With training rows `D` and stored parameters `β`,

$$
\mathcal{L}(\beta)=-\frac1{|D|}\sum_{(S,y)\in D}\log P(y\mid S;\beta)
\;+\;\frac{\lambda}{2|D|}\|\beta\|^2 ,
\qquad \lambda = 1 .
$$

The penalty is attached to the **summed** log-likelihood and then divided by
`|D|`, which is the only scaling under which it fades as data arrive. A fixed
coefficient on the *mean* log-likelihood keeps the same grip on the estimate at
every sample size and leaves parameter recovery on a bias floor that more data
cannot clear.

**Gradient.** With `p_x = P(x | S)` and residual `ρ_x = p_x − 1{x = y}`:

| parameterisation | derivative |
| --- | --- |
| logit, `s_x = θ_x` | `∂/∂θ_x += ρ_x` |
| full, `s_x = Σ_{z∈S∖x} U_{xz}` | `∂/∂U_{xz} += ρ_x` for each `z ∈ S∖{x}` |
| rank `r`, `U_{xz} = ⟨t_x, c_z⟩` | `∂/∂t_x += ρ_x Σ_{z∈S∖x} c_z`, and `∂/∂c_z += Σ_{x∈S∖z} ρ_x t_x` |

One observed choice therefore moves the target vector of every available item
and the context vectors of all the others.

**Optimiser.** Full-batch Adam, `β₁ = 0.9`, `β₂ = 0.999`, `ε = 1e-8`, step
`0.045` for low-rank factors and `0.07` otherwise, at most 1500 epochs.
Stopping is decided on the *training* objective: every five epochs, if the
improvement is below `1e-7` relative for three consecutive checks, the fit is
declared converged. The validation split is not used to pick an epoch — on a
split of a few hundred choices the validation curve is flat to within its own
noise long before the parameters settle, and stopping there halts the optimiser
early for no gain in held-out loss.

**No finite maximum.** If some item wins every contest it appears in, or a pair
never meets, the likelihood is maximised by parameters running off to infinity.
The lab watches for `max|β| > 14` and says so rather than printing the last
values the optimiser happened to reach.

**Selection protocol.** One shuffle, split 70 / 15 / 15, shared by every
estimator. Each rank is fitted from several seeded starts; the best start, and
then the best rank, are chosen on **validation** loss. Only then are the
selected rank, the logit and the full model scored on the **test** split, once.
Ranks that were not selected have no claim on the test split and are reported
without a test number.

**Parameter counts.** `n` for the logit, `2nr` at rank `r`, `n(n−1)` for the
full model. These are stored values, not identifiable degrees of freedom: the
factor rotation of §1 and the global shift of §3 both reduce the latter.

---

## 8. Recovery metrics

$$
\mathrm{RMSE}_{\text{centred}}=
\sqrt{\frac{1}{n(n-1)}\sum_{x\ne z}\Big(\tilde U_{xz}-\tilde{\hat U}_{xz}\Big)^2},
\qquad
\tilde U_{xz}=U_{xz}-\overline{U_{\text{off}}} ,
$$

with the centring justified in §3. This answers a different question from the
test loss: a misspecified rank can sit closer to the truth in this metric and
still predict worse, and the lab reports both rather than choosing one.

The **cyclic share** of a fitted model is `κ` computed on its estimated `A`. A
logit's share is zero by construction, since its advantages are differences of
one score per item. A fitted CDM tends to *overstate* `κ` on small samples,
because noise in the estimated advantages has no reason to be a gradient.

The sample-size study holds the true matrix fixed, grows the training set
through four nested sizes, repeats each a few times, and plots the mean centred
squared error with its standard error against a `1/m` line anchored at the
first point. Four sizes and a handful of browser-scale trials illustrate a
trend. They are not a rate.

---

## 9. Factoring a matrix that is already known

Separate question from §7, and the lab keeps the two views apart.

**Alternating least squares.** Holding `C` fixed, each target row solves a
small ridge-regularised least-squares problem over the `n−1` off-diagonal
entries of its row; then the roles swap. Each half-step is exact, so the error
never increases, but the limit can be a local optimum — which is why several
seeded starts are run and the best kept, and why the interface says so.

**Rank `n−1` is always exact.** Because the diagonal is unconstrained, take
`T = [I_{n−1} ; 1ᵀ]`. For each context item `z`, the `n−1` equations
`⟨t_x, c_z⟩ = U[x][z]`, `x ≠ z`, have a unique solution: dropping row `z` leaves
either the identity, or the identity missing coordinate `z` with the all-ones
row supplying it. Both are invertible.

A zero reconstruction error at rank `n−1` is a property of this construction. It
says nothing about prediction.

---

## 10. What is not claimed

- The lab's experiments are browser-scale, with a handful of items and a few
  thousand observations. A single seeded run is not an empirical finding.
- The worked example's factor values are illustrative starting numbers from the
  project notes, not fitted parameters and not measurements from any paper.
- None of the figures here reproduce published results of
  Seshadri, Peysakhovich and Ugander (ICML 2019), whose model this explains.
- The seeded generator is a linear congruential stream: reproducible, and in no
  sense cryptographic.
