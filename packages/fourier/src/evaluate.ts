/**
 * Evaluating a spectrum: partial sums along the whole curve (one inverse FFT)
 * and the epicycle chain at one moment.
 */
import { ifft } from "./fft.js";
import { frequencyAt, slotOf, topOf, weight, type Spectrum } from "./spectrum.js";

/** Reusable buffers for `partialSum` (each of length `m`). */
export interface Scratch {
    re: Float64Array;
    im: Float64Array;
}

/** The default sample count: a power of two, at least 256 and above four times the band. */
export function samplesFor(s: Spectrum): number {
    let m = 256;
    while (m <= 4 * topOf(s)) m <<= 1;
    return m;
}

/**
 * The weighted partial sum S_level(θ) = Σ_k weight(k, level)·c_k·e^{2πikθ} at
 * `m` points θ = j/m, by one inverse FFT. `level` may be fractional (see
 * `weight`); `m` must be a power of two above twice the band in use.
 * Returns `[x0, y0, x1, y1, ...]`, written into `out` when given.
 */
export function partialSum(
    s: Spectrum,
    level: number,
    m: number = samplesFor(s),
    scratch: Scratch = { re: new Float64Array(m), im: new Float64Array(m) },
    out: Float64Array = new Float64Array(2 * m),
): Float64Array {
    const { re, im } = scratch;
    re.fill(0);
    im.fill(0);
    const top = Math.min(topOf(s), Math.ceil(level));
    if (2 * top >= m) throw new RangeError(`partialSum: m = ${m} cannot carry the band ±${top}`);
    // Read in place: a frame's partial sum walks every term, and `coef` returns a new pair for each.
    for (let k = -top; k <= top; k++) {
        const w = weight(k, level);
        if (!w) continue;
        const j = 2 * slotOf(k);
        if (j + 1 >= s.c.length) continue;
        const i = (k + m) % m;
        re[i] = re[i]! + w * s.c[j]!;
        im[i] = im[i]! + w * s.c[j + 1]!;
    }
    ifft(re, im);
    for (let j = 0; j < m; j++) {
        out[2 * j] = re[j]!;
        out[2 * j + 1] = im[j]!;
    }
    return out;
}

/** Each spectrum's pair slots in descending amplitude, computed once per array. */
const ORDER = new WeakMap<Float64Array, Uint32Array>();

function amplitudeOrder(s: Spectrum): Uint32Array {
    let order = ORDER.get(s.c);
    if (!order) {
        const pairs = s.c.length >> 1;
        const amp = new Float64Array(pairs);
        for (let j = 0; j < pairs; j++) amp[j] = Math.hypot(s.c[2 * j]!, s.c[2 * j + 1]!);
        // A stable sort over the frequency order: the Python chain's order exactly.
        order = Uint32Array.from(
            Array.from({ length: pairs }, (_, j) => j).sort((a, b) => amp[b]! - amp[a]!),
        );
        ORDER.set(s.c, order);
    }
    return order;
}

/**
 * The curve at θ = `t`, summing the chain's first `terms` vectors (the
 * largest, as the Python `EpicycleChain` orders them); all of them by default.
 * For the whole curve at once, `sampleCurve` costs far less than a call per point.
 */
export function evaluateAt(s: Spectrum, t: number, terms?: number): [number, number] {
    const order = amplitudeOrder(s);
    const n = Math.min(terms ?? order.length, order.length);
    let x = 0;
    let y = 0;
    for (let i = 0; i < n; i++) {
        const j = order[i]!;
        const a = 2 * Math.PI * frequencyAt(j) * t;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const re = s.c[2 * j]!;
        const im = s.c[2 * j + 1]!;
        x += re * ca - im * sa;
        y += re * sa + im * ca;
    }
    return [x, y];
}

/** cos and sin of 2πj/n for j < n, interleaved, for the last `n` asked for. */
let turn = new Float64Array(0);
function turnOf(n: number): Float64Array {
    if (turn.length !== 2 * n) {
        turn = new Float64Array(2 * n);
        for (let j = 0; j < n; j++) {
            turn[2 * j] = Math.cos((2 * Math.PI * j) / n);
            turn[2 * j + 1] = Math.sin((2 * Math.PI * j) / n);
        }
    }
    return turn;
}

/**
 * The curve at the `n` points θ = i/n, summing the chain's first `terms`
 * vectors (the largest; all of them by default): `evaluateAt` at each, as
 * `[x0, y0, x1, y1, ...]`. `n` is any whole number. Every angle is a multiple
 * of 1/n of a turn, so it reads one table and calls no sine or cosine per
 * term. Written into `out` when given (length at least `2 · n`).
 */
export function sampleCurve(s: Spectrum, n: number, terms?: number, out: Float64Array = new Float64Array(2 * n)): Float64Array {
    if (!Number.isInteger(n) || n < 1) throw new RangeError(`sampleCurve: n = ${n} is not a whole number of points`);
    if (out.length < 2 * n) throw new RangeError(`sampleCurve: out holds ${out.length >> 1} points, not ${n}`);
    const order = amplitudeOrder(s);
    const count = Math.min(terms ?? order.length, order.length);
    const w = turnOf(n);
    out.fill(0, 0, 2 * n);
    for (let v = 0; v < count; v++) {
        const j = order[v]!;
        const re = s.c[2 * j]!;
        const im = s.c[2 * j + 1]!;
        // Point i stands at k·i/n of a turn: walk the table by k, modulo n.
        const step = ((frequencyAt(j) % n) + n) % n;
        let at = 0;
        for (let i = 0; i < n; i++) {
            const ca = w[2 * at]!;
            const sa = w[2 * at + 1]!;
            out[2 * i] = out[2 * i]! + re * ca - im * sa;
            out[2 * i + 1] = out[2 * i + 1]! + re * sa + im * ca;
            at += step;
            if (at >= n) at -= n;
        }
    }
    return out;
}

/** How `chainAt` orders the chain's vectors, and where it writes. */
export interface ChainOptions {
    /**
     * `"amplitude"` (the default): the largest first, as the Python
     * `EpicycleChain` orders them. `"frequency"`: the stored order 0, +1, −1,
     * +2, −2, ..., which never changes while the coefficients move, so a curve
     * morphing between two shapes never reorders its circles.
     */
    order?: "amplitude" | "frequency";
    /** Written into when given (length at least `2 · (terms + 1)`); no allocation. */
    out?: Float64Array;
}

/**
 * The chain's cumulative positions at θ = `t`: `[0, 0, x1, y1, ...]`, the
 * origin and then the tip of each of the first `terms` vectors (Python's
 * `positions_at` in the default order). The last pair is `evaluateAt(s, t,
 * terms)` in that order.
 */
export function chainAt(s: Spectrum, t: number, terms?: number, opts: ChainOptions = {}): Float64Array {
    const frequency = opts.order === "frequency";
    const order = frequency ? null : amplitudeOrder(s);
    const pairs = s.c.length >> 1;
    const n = Math.min(terms ?? pairs, pairs);
    const out = opts.out ?? new Float64Array(2 * (n + 1));
    if (out.length < 2 * (n + 1)) throw new RangeError(`chainAt: out holds ${out.length >> 1} points, not ${n + 1}`);
    out[0] = 0;
    out[1] = 0;
    let x = 0;
    let y = 0;
    for (let i = 0; i < n; i++) {
        const j = order ? order[i]! : i;
        const a = 2 * Math.PI * frequencyAt(j) * t;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const re = s.c[2 * j]!;
        const im = s.c[2 * j + 1]!;
        x += re * ca - im * sa;
        y += re * sa + im * ca;
        out[2 * i + 2] = x;
        out[2 * i + 3] = y;
    }
    return out;
}
