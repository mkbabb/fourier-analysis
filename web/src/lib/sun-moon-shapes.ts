/**
 * The sun and the moon the header's theme toggle draws on every route, and
 * `/morph` previews. The site loads the terms of their series
 * (`scripts/precompute_sun_moon.py`, ~4 kB) and sums their ten levels here; the
 * twenty curves themselves were ~200 kB of JSON that every route waited for
 * before it could mount.
 */
import { prepareFourierShape } from "@/lib/svg-fourier";
import series from "@/assets/sun-moon.json";

export const sunShape = prepareFourierShape(series.sun, series.levels, series.points);
export const moonShape = prepareFourierShape(series.moon, series.levels, series.points);
