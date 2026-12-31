/**
 * The curves the theme seat and /morph draw: each drawing's harmonic levels as
 * point arrays, summed from its series, and the blends between them.
 */

/** One term of a drawing's series: its frequency, and its coefficient's real and imaginary parts. */
export type SeriesTerm = number[];

/** A drawing's levels, ready for morphing. */
export interface FourierShape {
    levels: number[];
    /** The curve at each level: level → [x,y][] */
    pointsByLevel: Map<number, [number, number][]>;
}

// The SVG emission (Catmull-Rom through every point, 2dp at emission: X.F.W4
// SP-19 / DMT N-14) is `svgPathOf` in @mkbabb/fourier, byte-identical to the
// `pointsToSvgPath` it replaces.

/**
 * Sum a drawing's series at each of `levels`, at `n` even steps of the curve.
 * A level L is the first 2L + 1 terms in the order given, so each level adds to
 * the one before it and the whole set costs one pass over the terms.
 */
export function prepareFourierShape(terms: SeriesTerm[], levels: number[], n: number): FourierShape {
    if (!terms.length || !levels.length) throw new Error("prepareFourierShape: a drawing with no terms or no levels draws nothing.");
    const cos = Float64Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * i) / n));
    const sin = Float64Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * i) / n));
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    const pointsByLevel = new Map<number, [number, number][]>();
    let summed = 0;
    for (const level of levels) {
        for (const end = Math.min(terms.length, 2 * level + 1); summed < end; summed++) {
            const [k, re, im] = terms[summed];
            for (let i = 0; i < n; i++) {
                const at = (((k * i) % n) + n) % n;
                x[i] += re * cos[at] - im * sin[at];
                y[i] += re * sin[at] + im * cos[at];
            }
        }
        pointsByLevel.set(level, Array.from(x, (v, i): [number, number] => [v, y[i]]));
    }
    return { levels, pointsByLevel };
}

/**
 * Linearly interpolate between two same-length point arrays.
 * t=0 returns `a`, t=1 returns `b`.
 */
export function lerpPoints(
    a: [number, number][],
    b: [number, number][],
    t: number,
): [number, number][] {
    /**
     * X.F.W4 · SP-19 — FM-23, the UNIFORM-LENGTH assertion, and the one link
     * DMT N-15's emptiness check does NOT catch.
     *
     * `Math.min(a.length, b.length)` silently truncated to the shorter array, so
     * two shapes sampled at different resolutions cross-faded into a partial
     * path that closed early — geometrically wrong, entirely silent, and
     * INVISIBLE to an emptiness check because both operands are non-empty. The
     * two assertions are a pair by construction: one catches nothing present,
     * the other catches present-but-mismatched.
     */
    if (a.length !== b.length) {
        throw new Error(
            `lerpPoints: point arrays must be the same length (got ${a.length} and ${b.length}). ` +
                `Truncating to the shorter one produces a silently incomplete path.`,
        );
    }

    const t1 = 1 - t;
    return a.map(([ax, ay], i): [number, number] => [ax * t1 + b[i][0] * t, ay * t1 + b[i][1] * t]);
}

/**
 * Get the nearest pre-computed level for a given harmonic count.
 * Returns the largest level ≤ target (or the smallest available).
 */
export function nearestLevel(levels: number[], target: number): number {
    let best = levels[0];
    for (const l of levels) {
        if (l <= target) best = l;
        else break;
    }
    return best;
}

/**
 * Interpolate between two bracketing levels for smooth harmonic animation.
 * Returns a point array blended between the two nearest pre-computed levels.
 */
export function interpolateAtHarmonicLevel(
    shape: FourierShape,
    harmonicLevel: number,
): [number, number][] {
    const levels = shape.levels;
    const maxLevel = levels[levels.length - 1];
    const clamped = Math.max(levels[0], Math.min(maxLevel, harmonicLevel));

    // Find bracketing levels
    let lo = levels[0];
    let hi = levels[levels.length - 1];
    for (let i = 0; i < levels.length - 1; i++) {
        if (levels[i] <= clamped && levels[i + 1] >= clamped) {
            lo = levels[i];
            hi = levels[i + 1];
            break;
        }
    }

    const loPoints = shape.pointsByLevel.get(lo);
    const hiPoints = shape.pointsByLevel.get(hi);
    if (!loPoints || !hiPoints) {
        return loPoints ?? hiPoints ?? [];
    }

    if (lo === hi) return loPoints;

    const t = (clamped - lo) / (hi - lo);
    return lerpPoints(loPoints, hiPoints, t);
}
