"""Contour asset and compute endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from api.dependencies import get_contour, get_image_asset
from api.lib.crud import errors
from api.models.assets import ContourJobRequest, SaveContourRequest, SeriesJobRequest
from api.models.computation import (
    ComputeBasesRequest,
    ComputeEpicyclesRequest,
    ComputeResult,
)
from api.responses import contour_points, contour_response
from api.routers.jobs import JobCreated, created, job_error
from api.services import computation, compute_cache, jobs
from api.models.shared import ContourSettings
from api.services.database import get_db, touch_document
from api.services.image_storage import BlobNotFound, default_image_bounds, store_contour_asset

router = APIRouter(prefix="/api/contours", tags=["contours"])


@router.post("")
async def save_contour(req: SaveContourRequest):
    xs = req.points.get("x", [])
    ys = req.points.get("y", [])
    # X·F F-D7 (FW6-G14): the editor's bounds are written with it, on the POST
    # (a GET never backfills them): the edited contour's, else the image's at
    # the default extraction resize. The edited contour's extraction settings
    # come with it, so a link to the edit restores the Controls that led to it.
    contour_settings = None
    if req.from_contour is not None:
        src = await get_db().contours.find_one({"contour_hash": req.from_contour}, {"image_bounds": 1, "contour_settings": 1})
        if src is None:
            raise HTTPException(status_code=404, detail="Source contour not found")
        image_bounds = src.get("image_bounds")
        contour_settings = src.get("contour_settings")
    else:
        image_bounds = None
    if image_bounds is None:
        try:
            image_bounds = default_image_bounds(await get_image_asset(req.image_slug), ContourSettings().resize)
        except BlobNotFound as exc:
            raise HTTPException(status_code=404, detail="Image blob not found") from exc
    doc = await store_contour_asset(xs, ys, req.image_slug, source="editor", image_bounds=image_bounds,
                                    contour_settings=contour_settings)
    return contour_response(doc)


@router.get("/{contourHash}")
async def get_contour_endpoint(contourHash: str):
    doc = await get_contour(contourHash)
    return contour_response(doc)


async def epicycles_data(contourHash: str, req: ComputeEpicyclesRequest) -> dict:
    """compute/epicycles' ``data`` (wire form), from the cache or computed."""
    # F.W2 T-β — content-addressable compute cache. Hit returns immediately
    # without the FFT chain. Fail-open: cache errors fall through to compute.
    params = {"n_harmonics": req.n_harmonics, "n_points": req.n_points}
    cached = await compute_cache.lookup(
        contourHash, params, label="compute_epicycles"
    )
    if cached is not None:
        return cached
    doc = await get_contour(contourHash)
    xs, ys = contour_points(doc)
    data = await computation.compute_epicycles(
        xs, ys,
        n_harmonics=req.n_harmonics,
        n_points=req.n_points,
    )
    return await compute_cache.store(contourHash, params, data, label="compute_epicycles")


async def bases_data(contourHash: str, req: ComputeBasesRequest) -> dict:
    """compute/bases' ``data`` (wire form), from the cache or computed."""
    # F.W2 T-β — same content-addressable cache as epicycles (was unwired).
    params = {
        "max_degree": req.max_degree,
        "n_points": req.n_points,
        "levels": req.levels,
        "n_eval": req.n_eval,
        "families": req.families,
    }
    cached = await compute_cache.lookup(contourHash, params, label="compute_bases")
    if cached is not None:
        return cached
    doc = await get_contour(contourHash)
    xs, ys = contour_points(doc)
    data = await computation.compute_bases(
        xs, ys,
        max_degree=req.max_degree,
        n_points=req.n_points,
        levels=req.levels,
        n_eval=req.n_eval,
        families=req.families,
    )
    return await compute_cache.store(contourHash, params, data, label="compute_bases")


@router.post("/{contourHash}/compute/epicycles", response_model=ComputeResult)
async def compute_epicycles(contourHash: str, req: ComputeEpicyclesRequest):
    return ComputeResult(data=await epicycles_data(contourHash, req))


@router.post("/{contourHash}/compute/bases", response_model=ComputeResult)
async def compute_bases(contourHash: str, req: ComputeBasesRequest):
    return ComputeResult(data=await bases_data(contourHash, req))


async def series_work(
    contourHash: str,
    req: SeriesJobRequest,
    progress: jobs.Progress,
) -> dict:
    """The series half of a contour or image job, each only when asked for: an
    ``epicycles`` partial (the whole spectrum, which a client draws at a growing
    term count), then the bases, whose levels report as ``bases`` stages."""
    out: dict[str, Any] = {}
    if req.epicycles is not None:
        progress.stage("epicycles", 0.0)
        out["epicycles"] = await epicycles_data(contourHash, req.epicycles)
        progress.stage("epicycles", 1.0)
        progress.partial("epicycles", out["epicycles"])
    if req.bases is not None:
        progress.stage("bases", 0.0)
        out["bases"] = await bases_data(contourHash, req.bases)
    return out


def job_stages(costs: dict[str, float]) -> jobs.Stages:
    """A job's bar: each stage it runs, in order, over its share of their cost
    in seconds."""
    total, at, stages = sum(costs.values()), 0.0, {}
    for name, cost in costs.items():
        stages[name] = (at / total, (at + cost) / total)
        at += cost
    return stages


def series_costs(req: SeriesJobRequest) -> dict[str, float]:
    """The series' measured costs in seconds (2026-11-14: epicycles 0.02 s,
    bases 0.6-0.7 s), for the ones a request asks for."""
    costs = {}
    if req.epicycles is not None:
        costs["epicycles"] = 0.03
    if req.bases is not None:
        costs["bases"] = 0.65
    return costs


@router.post("/{contourHash}/jobs", status_code=202, response_model=JobCreated)
async def start_contour_job(contourHash: str, req: ContourJobRequest) -> Any:
    """compute/epicycles and compute/bases as one job (an edited contour's
    recompute): ``result`` carries the ones asked for, each compute's ``data``."""
    doc = await get_contour(contourHash)
    # Recency rides the write verbs (X·F F-D5): an outline opened by its key is
    # never extracted again, so its job is the use that keeps it and its picture.
    await touch_document("contours", {"_id": doc["_id"]})
    await touch_document("images", {"image_slug": doc.get("image_slug")})

    async def work(progress: jobs.Progress) -> dict:
        return await series_work(contourHash, req, progress)

    try:
        job = jobs.registry.start("contour", job_stages(series_costs(req)), work, job_error)
    except jobs.TooManyJobs:
        return errors.rate_limited(5, detail="too many computations in progress")
    return created(job)
