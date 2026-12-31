/**
 * Long lists of numbers as `Float64Array`s, and back.
 *
 * A saved draft carries the drawing's series: some 300 000 numbers in plain
 * arrays. The database write copies its value on the calling thread, one
 * boxed number at a time for a plain array, and as one block of bytes for a
 * typed one. The values are exact both ways.
 */

/** Shorter lists are copied as quickly as they are. */
const LONG = 64;

function isLongNumbers(v: unknown): v is number[] {
    return Array.isArray(v) && v.length >= LONG && v.every((n) => typeof n === "number");
}

function mapped(v: unknown, leaf: (v: unknown) => unknown): unknown {
    const at = leaf(v);
    if (at !== v || v === null || typeof v !== "object" || ArrayBuffer.isView(v)) return at;
    if (Array.isArray(v)) return v.map((x) => mapped(x, leaf));
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapped(x, leaf)]));
}

/** `value` copied, each long list of numbers as a `Float64Array`. */
export function packNumbers(value: unknown): unknown {
    return mapped(value, (v) => (isLongNumbers(v) ? Float64Array.from(v) : v));
}

/** What `packNumbers` was given: its typed arrays as plain lists again. */
export function unpackNumbers<T>(value: unknown): T {
    return mapped(value, (v) => (v instanceof Float64Array ? Array.from(v) : v)) as T;
}
