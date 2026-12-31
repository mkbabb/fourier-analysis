"""Basis evaluation (synthesis) for animation and visualization.

Evaluates truncated basis expansions at evenly spaced points and
precomputes partial sums for frontend transfer.
"""

from __future__ import annotations

from collections.abc import Callable, Collection

import numpy as np
from numpy.polynomial import chebyshev, legendre
from numpy.typing import NDArray

from fourier_analysis.bases_fitting import (
    BasisDecomposition,
    approximate_curve,
    chebyshev_fit,
)


def evaluate_partial_sum(
    decomposition: BasisDecomposition,
    degree: int,
    n_eval: int = 1000,
) -> NDArray[np.float64 | np.complex128]:
    """Evaluate a truncated series at evenly spaced points.

    Parameters
    ----------
    decomposition : BasisDecomposition
        The basis decomposition to evaluate.
    degree : int
        Number of terms to include.
    n_eval : int
        Number of evaluation points.

    Returns
    -------
    NDArray
        Evaluated values. Complex for Fourier, real for polynomial bases.
    """
    basis = decomposition.basis

    # Collect coefficients up to `degree`
    coeff_dict: dict[int, complex] = {}
    for comp in decomposition.components:
        if basis == "fourier":
            if abs(comp.index) <= degree:
                coeff_dict[comp.index] = comp.coefficient
        else:
            if 0 <= comp.index <= degree:
                coeff_dict[comp.index] = comp.coefficient

    if basis == "fourier":
        t = np.linspace(0, 1, n_eval, endpoint=False)
        result = np.zeros(n_eval, dtype=np.complex128)
        for k, c in coeff_dict.items():
            result += c * np.exp(2j * np.pi * k * t)
        return result

    # Polynomial bases — evaluate over the canonical orthogonality domain
    # [-1, 1]. Endpoint conditioning for closed-contour visualization is a
    # plotting concern and lives in the caller, not in the evaluator.
    s = np.linspace(-1, 1, n_eval)
    max_k = max(coeff_dict.keys()) if coeff_dict else 0
    coeffs_arr = np.zeros(max_k + 1, dtype=np.float64)
    for k, c in coeff_dict.items():
        coeffs_arr[k] = c.real

    if basis == "chebyshev":
        return chebyshev.chebval(s, coeffs_arr)
    elif basis == "legendre":
        return legendre.legval(s, coeffs_arr)
    else:
        raise ValueError(f"Unknown basis: {basis!r}")


def _default_levels(max_degree: int) -> list[int]:
    """Generate a geometric progression of truncation levels."""
    levels = set()
    k = 1
    while k <= max_degree:
        levels.add(k)
        k = max(k + 1, int(k * 1.5))
    levels.add(max_degree)
    return sorted(levels)


def _serialize_decomposition(decomp: BasisDecomposition) -> dict:
    """Convert a BasisDecomposition to a JSON-serializable dict."""
    return {
        "basis": decomp.basis,
        "domain": list(decomp.domain),
        "components": [
            {
                "index": c.index,
                "coefficient": [c.coefficient.real, c.coefficient.imag],
                "amplitude": c.amplitude,
                "phase": c.phase,
            }
            for c in decomp.components
        ],
    }


# The bases `build_animation_data` can sum.
FAMILIES = ("fourier", "chebyshev", "legendre")


def build_animation_data(
    contour_points: NDArray[np.complex128],
    max_degree: int,
    levels: list[int] | None = None,
    n_eval: int = 1000,
    on_level: Callable[[int, int], None] | None = None,
    families: Collection[str] = FAMILIES,
    decimals: int | None = None,
) -> dict:
    """Precompute partial sums for frontend transfer.

    Parameters
    ----------
    contour_points : 1-D complex array
    max_degree : int
    levels : list of int, optional
        Truncation levels to precompute. Defaults to a geometric progression.
    n_eval : int
        Evaluation points per partial sum.
    on_level : callable, optional
        Called as ``on_level(done, total)`` as the work advances: once after
        the fit, then after each polynomial level (a progress report; it may
        raise to stop).
    families : collection of str
        The bases to sum (``FAMILIES``); the answer carries only these.
    decimals : int, optional
        Round every point to this many decimals (full precision by default).

    Returns
    -------
    dict
        Serializable dictionary with original path, decompositions, and
        partial sums at each level for each basis.
    """
    if levels is None:
        levels = _default_levels(max_degree)

    approx = approximate_curve(contour_points, max_degree)
    total = len(levels) + 1
    if on_level is not None:
        on_level(1, total)

    def points(values: NDArray[np.float64]) -> list[float]:
        return (values if decimals is None else np.round(values, decimals)).tolist()

    partial_sums: dict[str, dict[int, dict[str, list[float]]]] = {}

    # Fourier partial sums (complex -> x, y)
    if "fourier" in families:
        partial_sums["fourier"] = {}
        for n in levels:
            vals = evaluate_partial_sum(approx.fourier, n, n_eval)
            partial_sums["fourier"][n] = {
                "x": points(vals.real),
                "y": points(vals.imag),
            }

    # Polynomial basis partial sums — fit separately at each level
    # (truncating a high-degree fit is incorrect for equispaced data)
    x_signal = contour_points.real.astype(np.float64)
    y_signal = contour_points.imag.astype(np.float64)
    eps = 0.03
    s_eval = np.linspace(-1 + eps, 1 - eps, n_eval)

    # The least-squares polynomial of degree n is one polynomial whichever
    # basis spans it, so the Legendre partial sum at a level IS the Chebyshev
    # one: one fit and one evaluation serve both. Re-fitting per basis and
    # converting the coefficients (an O(n²) Clenshaw in polynomial objects)
    # was ~60% of a bases request and moved no point by more than 1e-9.
    polynomials = [name for name in ("chebyshev", "legendre") if name in families]
    for name in polynomials:
        partial_sums[name] = {}
    for done, n in enumerate(levels if polynomials else []):
        deg = min(n, len(contour_points) - 1)
        xy = {
            "x": points(chebyshev.chebval(s_eval, chebyshev_fit(x_signal, deg))),
            "y": points(chebyshev.chebval(s_eval, chebyshev_fit(y_signal, deg))),
        }
        for name in polynomials:
            partial_sums[name][n] = xy
        if on_level is not None:
            on_level(done + 2, total)

    # Serialize decompositions
    decompositions = {}
    if "fourier" in families:
        decompositions["fourier"] = _serialize_decomposition(approx.fourier)
    for basis_name in polynomials:
        decompositions[f"{basis_name}_x"] = _serialize_decomposition(approx.x[basis_name])
        decompositions[f"{basis_name}_y"] = _serialize_decomposition(approx.y[basis_name])

    return {
        "original": {
            "x": points(contour_points.real),
            "y": points(contour_points.imag),
        },
        "decompositions": decompositions,
        "partial_sums": partial_sums,
        "eval_points": np.linspace(0, 1, n_eval, endpoint=False).tolist(),
        "levels": levels,
    }
