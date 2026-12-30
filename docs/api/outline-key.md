# An outline by its key: the client contract

A link names the outline it draws by a short key, `o`: the first 12 hex digits of the
outline's `contour_hash`. One request turns the key back into the drawing and the settings
that made it.

## `GET /api/images/{slug}/contours/{prefix}`

`prefix` is 12 to 64 lowercase hex digits. Send the image's own session header as for the
image itself (`GET /api/images/{slug}`): whoever may read the image may read its outlines.

| status | when | what the page does |
|---|---|---|
| 200 | the image has one outline that begins so | draw it |
| 404 | the image cannot be read, or it has no such outline (never made, or pruned) | draw the image's default outline |
| 409 | two of the image's outlines begin alike | ask again with more digits |
| 422 | not 12 to 64 lowercase hex digits | as 404 |

The 200 is the shape `extract-contour` and `POST /api/contours` return, with one field new to
all three:

```json
{"contour_hash": "a1b2c3d4e5f6…", "image_slug": "…", "source": "editor",
 "points": {"x": [], "y": []}, "bbox": {}, "image_bounds": {},
 "contour_settings": {"strategy": "auto", "resize": 1024, "blur_sigma": 0.5, "…": "…"}}
```

`contour_settings` holds the extraction settings that made the outline (every
`ContourSettings` field but `n_harmonics`, which is the link's `n`). An edited outline
carries the settings of the outline it was edited from. It is `null` for an outline that
was not extracted, or that was stored before the settings were kept.

## Opening a link

1. `GET` the outline by its key and draw it.
2. `POST /api/contours/{contour_hash}/jobs` for its series (`compute-jobs.md`). Do not start
   an image job: it would extract the outline for `contour_settings` over the edit.
3. Set the Controls from `contour_settings` when it is there.

## How long a key lasts

An outline no saved piece uses is pruned 30 days after its last use
(`ASSET_MAX_AGE_DAYS`). Extracting it, saving it and starting a job on it are uses, and keep
its picture too; reading it is not. An outline a live piece uses is kept as long as the piece.
