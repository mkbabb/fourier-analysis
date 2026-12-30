/**
 * What the calls a draw makes cost: bytes allocated and microseconds per call,
 * on the built package. `npm run bench`. Bytes are counted with no collection
 * inside the window (the script refuses a window the collector ran in); each
 * pair of rows is timed in turns, and the median of the rounds is given.
 *
 * A second package can stand beside this one, to compare a release:
 * `node --expose-gc bench/draws.mjs <path to its dist/index.js>`.
 */
import { PerformanceObserver, performance } from "node:perf_hooks";
import { loadavg } from "node:os";
import { pathToFileURL } from "node:url";
import * as here from "../dist/index.js";

const other = process.argv[2] ? await import(pathToFileURL(process.argv[2]).href) : null;
const ROUNDS = 9;
/** A picture's band: 401 circles, as the web app draws. */
const TOP = 200;
const c = new Float64Array(2 * (2 * TOP + 1));
for (let j = 0; 2 * j + 1 < c.length; j++) {
    const r = 1 / (1 + Math.ceil(j / 2)) ** 1.5;
    c[2 * j] = r * Math.cos(j * 1.7);
    c[2 * j + 1] = r * Math.sin(j * 1.7);
}
const s = { c };
const trail = new Float64Array(2 * 1200);
const joints = new Float64Array(2 * (2 * TOP + 2));
const scratch = { re: new Float64Array(512), im: new Float64Array(512) };
const points = new Float64Array(2 * 512);
let t = 0;
let sink = 0;
const next = () => (t = (t + 0.0013) % 1);

const pointwise = (lib) => () => {
    for (let i = 0; i < 1200; i++) {
        const [x, y] = lib.evaluateAt(s, i / 1200);
        trail[2 * i] = x;
        trail[2 * i + 1] = y;
    }
    sink += trail[7];
};
/** name, calls per window, the call. */
const rows = [
    ["evaluateAt", 400, () => (sink += here.evaluateAt(s, next())[0])],
    ["the trail's 1200 points, evaluateAt each", 4, pointwise(here)],
    ["the trail's 1200 points, sampleCurve", 4, () => (sink += here.sampleCurve(s, 1200, undefined, trail)[7])],
    ["chainAt, into a buffer", 400, () => (sink += here.chainAt(s, next(), undefined, { out: joints })[9])],
    ["partialSum, 512 points, into buffers", 400, () => (sink += here.partialSum(s, 60 + next(), 512, scratch, points)[9])],
];
if (other) {
    rows.push(["(other) the trail's 1200 points", 4, pointwise(other)]);
    rows.push(["(other) partialSum, 512 points, into buffers", 400, () => (sink += other.partialSum(s, 60 + next(), 512, scratch, points)[9])]);
}

let collections = 0;
const watch = new PerformanceObserver((list) => (collections += list.getEntries().length));
watch.observe({ entryTypes: ["gc"] });
const settle = () => new Promise((r) => setTimeout(r, 5));
const median = (xs) => xs.toSorted((a, b) => a - b)[xs.length >> 1];

for (const [, n, run] of rows) for (let i = 0; i < 60 * n; i++) run();
const times = rows.map(() => []);
const bytes = rows.map(() => []);
for (let round = 0; round < ROUNDS; round++) {
    for (const [i, [name, n, run]] of rows.entries()) {
        const t0 = performance.now();
        for (let k = 0; k < n; k++) run();
        times[i].push(((performance.now() - t0) * 1000) / n);
        globalThis.gc();
        await settle();
        collections = 0;
        const b0 = process.memoryUsage().heapUsed;
        for (let k = 0; k < n; k++) run();
        const b1 = process.memoryUsage().heapUsed;
        await settle();
        if (collections) console.error(`round ${round}: the collector ran inside "${name}"; its bytes are left out`);
        else bytes[i].push((b1 - b0) / n);
    }
}
watch.disconnect();
console.log(`node ${process.version}, load ${loadavg()[0].toFixed(1)}, ${ROUNDS} rounds, ${2 * TOP + 1} terms (${Number.isFinite(sink) ? "ok" : "not finite"})`);
console.table(
    Object.fromEntries(
        rows.map(([name], i) => [name, { "us/call": +median(times[i]).toFixed(1), "bytes/call": bytes[i].length ? Math.round(median(bytes[i])) : "n/a" }]),
    ),
);
