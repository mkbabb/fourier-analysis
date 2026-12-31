#!/usr/bin/env python3
"""Write the sun and the moon as the terms of their series, the one form the site loads.

The theme seat draws both on every route, at any of ten levels of 512 points.
Those twenty curves are ~200 kB of JSON; the terms they are sums of are ~4 kB,
and `web/src/lib/sun-moon-shapes.ts` sums them at boot in about a millisecond.

A level L is the sum of its drawing's first 2L + 1 terms, in the drawing's own
order: the sun's runs by frequency (0, 1, -1, 2, -2, ...), the moon's by
amplitude, as each drawing's levels were made.

Reads  web/src/assets/fourier-paths/{sun,moon}.json
Writes web/src/assets/sun-moon.json
"""

from __future__ import annotations

import json
from pathlib import Path

ASSETS = Path(__file__).resolve().parent.parent / "web" / "src" / "assets"
OUT = ASSETS / "sun-moon.json"


def terms(name: str) -> tuple[list[list[float]], list[int], int]:
    src = json.loads((ASSETS / "fourier-paths" / f"{name}.json").read_text())
    components = src["decomposition"]["components"]
    if name == "sun":
        components = sorted(components, key=lambda c: (abs(c["index"]), c["index"] < 0))
    # Four decimals in a 200-unit box. Trailing terms that round away are left out.
    out = [[c["index"], *(round(v, 4) for v in c["coefficient"])] for c in components]
    while out[-1][1:] == [0, 0]:
        out.pop()
    return out, src["levels"], src["n_eval"]


def main() -> None:
    sun, levels, points = terms("sun")
    moon, moon_levels, moon_points = terms("moon")
    assert (levels, points) == (moon_levels, moon_points), "the two drawings morph point for point"
    data = {"levels": levels, "points": points, "sun": sun, "moon": moon}
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(f"{OUT.name}: {OUT.stat().st_size} bytes, {len(sun)} + {len(moon)} terms")


if __name__ == "__main__":
    main()
