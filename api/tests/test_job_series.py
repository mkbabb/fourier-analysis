"""A job computes, and sends, only the series its body asks for.

A workspace's first view draws the epicycles. The job used to compute the three
bases at every level as well and send them with it, at full double precision:
6.3 MB, of which the page drew some 0.1 MB. The bases are now asked for when a
polynomial basis is shown, one family of them, at a thousandth of a pixel.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from conftest import asgi, requires_mongo, run_db
from test_compute_jobs import JSON, Stream

from api.services import computation

HASH = "jobseries" + "0" * 55
N_POINTS = 1024


def _contour() -> tuple[list[float], list[float]]:
    """A closed curve in a photograph's frame (some 1000 px across)."""
    t = np.linspace(0.0, 2.0 * np.pi, N_POINTS, endpoint=False)
    z = 310.123456789 * np.exp(1j * t) + 97.7 * np.exp(-5j * t) + 21.3 * np.exp(31j * t)
    return z.real.tolist(), z.imag.tolist()


async def _job(body: dict[str, Any]) -> tuple[int, list[tuple[int, str, dict[str, Any]]]]:
    status, raw = await asgi("POST", f"/api/contours/{HASH}/jobs", json.dumps(body).encode(), JSON)
    if status != 202:
        return status, []
    s = Stream(json.loads(raw)["events_url"])
    got = [e async for e in s.events(timeout=60.0)]
    await s.close()
    return status, got


def _run(*bodies: dict[str, Any]) -> list[tuple[int, list[tuple[int, str, dict[str, Any]]]]]:
    from api.services import database

    async def body(db: Any) -> Any:
        database._db = db
        try:
            xs, ys = _contour()
            await db.contours.insert_one(
                {"contour_hash": HASH, "source": "editor", "points": {"x": xs, "y": ys}, "image_bounds": None}
            )
            out = [await _job(b) for b in bodies]
            out.append((await db.compute_cache.count_documents({}), []))
            return out
        finally:
            database._db = None

    return run_db(body)


EPICYCLES = {"n_harmonics": 200, "n_points": N_POINTS}
BASES = {"max_degree": 200, "n_points": N_POINTS, "levels": [4, 100, 200], "n_eval": N_POINTS}


@requires_mongo
def test_a_job_that_asks_for_the_epicycles_neither_computes_nor_sends_the_bases(monkeypatch):
    async def _never(*_a: Any, **_k: Any) -> Any:
        raise AssertionError("the bases were computed and nobody asked")

    monkeypatch.setattr(computation, "compute_bases", _never)
    (status, got), _ = _run({"epicycles": EPICYCLES})
    assert status == 202
    assert got[-1][1] == "result"
    assert set(got[-1][2]) == {"epicycles"}
    stages = [d for _, ev, d in got if ev == "stage"]
    assert all(d["stage"] != "bases" for d in stages)
    # The bar is the work asked for: it ends full.
    assert stages[-1]["fraction"] == 1.0
    # The whole answer, twice over (the partial and the result), stays small.
    assert sum(len(json.dumps(d, separators=(",", ":"))) for *_, d in got) < 330_000


@requires_mongo
def test_the_bases_come_alone_in_the_family_asked_for_at_a_thousandth_of_a_pixel():
    (_, got), (_, both), entries = _run(
        {"bases": {**BASES, "families": ["chebyshev"]}},
        {"bases": BASES},
    )
    result = got[-1][2]
    assert set(result) == {"bases"}
    sums = result["bases"]["partial_sums"]
    assert set(sums) == {"chebyshev"}
    assert set(result["bases"]["decompositions"]) == {"chebyshev_x", "chebyshev_y"}
    full = both[-1][2]["bases"]["partial_sums"]
    assert set(full) == {"fourier", "chebyshev", "legendre"}
    # The one family stands for both polynomial bases.
    assert sums["chebyshev"] == full["chebyshev"] == full["legendre"]
    assert all(v == round(v, 3) for level in sums["chebyshev"].values() for axis in level.values() for v in axis)
    assert entries[0] == 2


@requires_mongo
def test_one_set_of_families_is_one_cache_entry_and_a_job_with_no_series_is_refused():
    a = {"bases": {**BASES, "families": ["legendre", "chebyshev"]}}
    b = {"bases": {**BASES, "families": ["chebyshev", "legendre", "legendre"]}}
    (_, first), (_, second), (refused, _), entries = _run(a, b, {})
    assert first[-1][2] == second[-1][2]
    assert refused == 422
    assert entries[0] == 1


def test_the_page_sums_the_fourier_levels_from_the_spectrum_it_holds():
    """What lets the page leave ``fourier`` out: the epicycles' coefficients, as
    the wire carries them, sum to the same curve at every level."""
    import asyncio

    xs, ys = _contour()

    async def both() -> tuple[dict[str, Any], dict[str, Any]]:
        return (
            await computation.compute_epicycles(xs, ys, n_harmonics=200, n_points=N_POINTS),
            await computation.compute_bases(
                xs, ys, max_degree=200, n_points=N_POINTS, levels=BASES["levels"], n_eval=N_POINTS
            ),
        )

    ep, bs = asyncio.run(both())
    t = np.arange(N_POINTS) / N_POINTS
    for level in BASES["levels"]:
        z = sum(
            complex(*c["coefficient"]) * np.exp(2j * np.pi * c["index"] * t)
            for c in ep["components"]
            if abs(c["index"]) <= level
        )
        want = bs["partial_sums"]["fourier"][level]
        assert np.abs(z.real - want["x"]).max() < 2e-3
        assert np.abs(z.imag - want["y"]).max() < 2e-3


def test_the_edge_compresses_the_event_stream_and_never_the_apis_json():
    conf = (Path(__file__).resolve().parents[2] / "nginx" / "fourier.conf").read_text()
    m = re.search(r"^\s*gzip_types ([^;]+);", conf, re.M)
    assert m is not None
    types = m.group(1).split()
    assert "text/event-stream" in types
    # JSON carries strong ETags that `If-Match` replays (PD-1).
    assert not [t for t in types if "json" in t]


@pytest.mark.parametrize("families", [[], ["hermite"]])
@requires_mongo
def test_a_family_the_api_cannot_sum_is_refused(families):
    (status, _), _ = _run({"bases": {**BASES, "families": families}})
    assert status == 422
