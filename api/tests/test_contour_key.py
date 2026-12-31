"""An image's outline by its short key: ``GET /api/images/{slug}/contours/{prefix}``.

A shared link names the outline it draws by the first 12 hex digits of its
``contour_hash``. The key resolves among that image's outlines alone, behind the
image's read gate, and the outline carries the extraction settings that made it,
so one key restores the drawing and its Controls.

Driven through the real ASGI stack against a throwaway database.
"""

from __future__ import annotations

import asyncio
import io
import json
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from PIL import Image, ImageDraw

import api.services.database as database
from api.config import settings
from api.models.shared import ContourSettings
from api.services import jobs

from conftest import asgi, asgi_full, requires_mongo, run_db

OWNER, TOKEN = "alpha-beta-gamma-delta", "tok-alpha"
IMAGE, OTHER_IMAGE = "tidy-image-slug-here", "other-image-slug-here"
SETTINGS = {"strategy": "threshold", "resize": 256, "min_contour_length": 10, "n_points": 128}
EDIT = {"x": [-10.0, 10.0, 10.0, -10.0], "y": [-10.0, -10.0, 10.0, 10.0]}
JSON = ("Content-Type", "application/json")


@pytest.fixture
def blob_dir(tmp_path, monkeypatch):
    d = tmp_path / "blobs"
    d.mkdir()
    monkeypatch.setattr(settings, "blob_dir", str(d))
    return d


async def _bind(db: Any) -> None:
    database._db = db
    await db.images.create_index("image_slug", unique=True)
    await db.images.create_index("sha256", unique=True)
    await db.contours.create_index("contour_hash", unique=True)


async def _image(db: Any, slug: str = IMAGE) -> None:
    await db.images.insert_one({"image_slug": slug, "sha256": slug, "deleted_at": None})


async def _contour(db: Any, contour_hash: str, image_slug: str = IMAGE) -> None:
    now = datetime.now(UTC)
    await db.contours.insert_one(
        {
            "contour_hash": contour_hash,
            "image_slug": image_slug,
            "source": "extract",
            "point_count": 2,
            "bbox": {},
            "points": {"x": [0.0, 1.0], "y": [0.0, 1.0]},
            "created_at": now,
            "last_accessed_at": now,
        }
    )


async def _by_key(slug: str, key: str, token: str | None = None) -> tuple[int, dict, dict]:
    headers = [("X-Session-Token", token)] if token else []
    status, head, raw = await asgi_full(
        "GET", f"/api/images/{slug}/contours/{key}", headers=headers
    )
    return status, head, json.loads(raw)


def _disc() -> bytes:
    img = Image.new("RGB", (200, 160), "white")
    ImageDraw.Draw(img).ellipse((40, 20, 160, 140), fill="black")
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


async def _upload(content: bytes) -> str:
    form = b'--b\r\nContent-Disposition: form-data; name="file"; filename="d.png"\r\n'
    form += b"Content-Type: image/png\r\n\r\n" + content + b"\r\n--b--\r\n"
    status, raw = await asgi(
        "POST", "/api/images", form, [("Content-Type", "multipart/form-data; boundary=b")]
    )
    assert status == 200, raw
    return json.loads(raw)["image_slug"]


async def _extract(slug: str) -> dict:
    status, raw = await asgi(
        "POST",
        f"/api/images/{slug}/extract-contour",
        json.dumps({"contour_settings": SETTINGS}).encode(),
        [JSON],
    )
    assert status == 200, raw
    return json.loads(raw)


@requires_mongo
def test_a_key_resolves_within_its_image_only():
    a, b = "a1b2c3d4e5f6" + "0" * 52, "a1b2c3d4e5f6" + "1" * 52

    async def body(db):
        await _bind(db)
        await _image(db)
        await _image(db, OTHER_IMAGE)
        await _contour(db, a)
        await _contour(db, b, OTHER_IMAGE)
        return [
            await _by_key(IMAGE, a[:12]),
            await _by_key(IMAGE, a),
            await _by_key(OTHER_IMAGE, a[:12]),
            await _by_key(IMAGE, b[:13]),
            await _by_key("no-such-image-here", a[:12]),
        ]

    short, whole, other, foreign, imageless = run_db(body)
    assert (short[0], short[2]["contour_hash"]) == (200, a)
    assert short[2]["points"] == {"x": [0.0, 1.0], "y": [0.0, 1.0]}
    assert (whole[0], whole[2]["contour_hash"]) == (200, a)
    assert (other[0], other[2]["contour_hash"]) == (200, b)
    assert foreign[0] == 404, "another image's outline is not named here"
    assert imageless[0] == 404


@requires_mongo
def test_two_outlines_that_begin_alike_are_a_409_and_more_digits_settle_it():
    a, b = "a1b2c3d4e5f6" + "0" * 52, "a1b2c3d4e5f6" + "1" * 52

    async def body(db):
        await _bind(db)
        await _image(db)
        await _contour(db, a)
        await _contour(db, b)
        return await _by_key(IMAGE, a[:12]), await _by_key(IMAGE, b[:13])

    both, one = run_db(body)
    assert both[0] == 409
    assert (one[0], one[2]["contour_hash"]) == (200, b)


@pytest.mark.parametrize("key", ["a1b2c3d4e5f", "A1B2C3D4E5F6", "a1b2c3d4e5f.", "0" * 65])
@requires_mongo
def test_a_malformed_key_is_refused(key):
    async def body(db):
        await _bind(db)
        await _image(db)
        await _contour(db, "a1b2c3d4e5f6" + "0" * 52)
        return await _by_key(IMAGE, key)

    assert run_db(body)[0] == 422


@requires_mongo
def test_a_drafts_outline_is_its_owners_alone():
    h = "a1b2c3d4e5f6" + "0" * 52

    async def body(db):
        await _bind(db)
        await db.users.insert_one({"_id": OWNER})
        await db.sessions.insert_one(
            {
                "_id": TOKEN,
                "user_slug": OWNER,
                "expires_at": datetime.now(UTC) + timedelta(days=1),
            }
        )
        await _image(db)
        await _contour(db, h)
        await db.visualizations.insert_one(
            {
                "slug": "one-two-three-four",
                "image_slug": IMAGE,
                "owner_slug": OWNER,
                "visibility": "draft",
                "deleted_at": None,
            }
        )
        draft = await _by_key(IMAGE, h[:12]), await _by_key(IMAGE, h[:12], TOKEN)
        await db.visualizations.update_one({}, {"$set": {"visibility": "public"}})
        return *draft, await _by_key(IMAGE, h[:12])

    stranger, owner, public = run_db(body)
    assert stranger[0] == 404
    assert owner[0] == 200
    assert owner[1]["cache-control"] == "private, no-store"
    assert public[0] == 200
    assert public[1]["cache-control"] == "public, max-age=86400"


@requires_mongo
def test_the_outline_carries_the_settings_that_made_it_and_so_does_its_edit(blob_dir):
    async def body(db):
        await _bind(db)
        slug = await _upload(_disc())
        extracted = await _extract(slug)
        status, raw = await asgi(
            "POST",
            "/api/contours",
            json.dumps(
                {"image_slug": slug, "points": EDIT, "from_contour": extracted["contour_hash"]}
            ).encode(),
            [JSON],
        )
        assert status == 200, raw
        edited = json.loads(raw)["contour_hash"]
        return (
            await _by_key(slug, extracted["contour_hash"][:12]),
            await _by_key(slug, edited[:12]),
        )

    extracted, edited = run_db(body)
    made = ContourSettings(**SETTINGS).model_dump(include=set(ContourSettings.EXTRACTION_FIELDS))
    assert extracted[2]["contour_settings"] == made
    assert edited[2]["source"] == "editor"
    assert edited[2]["points"] == EDIT
    assert edited[2]["contour_settings"] == made


@requires_mongo
def test_a_cached_extraction_belongs_to_the_picture_as_it_is_named_now(blob_dir):
    """The janitor pruned the picture and kept its outline; the same picture,
    uploaded again under a new slug, answers from the cache and by its key."""

    async def body(db):
        await _bind(db)
        slug = await _upload(_disc())
        first = await _extract(slug)
        await db.images.delete_one({"image_slug": slug})
        await db.contours.update_one({}, {"$unset": {"contour_settings": ""}})
        again = await _upload(_disc())
        assert again != slug
        second = await _extract(again)
        assert second["contour_hash"] == first["contour_hash"]
        return again, await _by_key(again, second["contour_hash"][:12])

    again, (status, _head, found) = run_db(body)
    assert status == 200
    assert found["image_slug"] == again
    assert found["contour_settings"]["resize"] == SETTINGS["resize"]


@requires_mongo
def test_opening_a_linked_outline_keeps_it_and_its_picture(monkeypatch):
    """A link's outline is never extracted again: its series job is the use the
    janitor's window counts from. The read itself still writes nothing."""
    h = "a1b2c3d4e5f6" + "0" * 52
    old = datetime.now(UTC) - timedelta(days=25)

    async def body(db):
        await _bind(db)
        await _image(db)
        await _contour(db, h)
        for name in ("images", "contours"):
            await db[name].update_one({}, {"$set": {"last_accessed_at": old}})

        async def ages() -> list[timedelta]:
            now = datetime.now(UTC)
            return [
                now - (await db[name].find_one({}))["last_accessed_at"]
                for name in ("images", "contours")
            ]

        await _by_key(IMAGE, h[:12])
        read = await ages()

        async def nothing(*_a, **_k):
            return {}

        monkeypatch.setattr("api.routers.contours.series_work", nothing)
        status, raw = await asgi("POST", f"/api/contours/{h}/jobs", b'{"epicycles": {}}', [JSON])
        assert status == 202, raw
        used = await ages()
        await asyncio.gather(*(j.task for j in jobs.registry._jobs.values()))
        return read, used

    read, used = run_db(body)
    assert all(age > timedelta(days=24) for age in read)
    assert all(age < timedelta(minutes=5) for age in used)
