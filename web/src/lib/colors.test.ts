import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The palette is read without restyling the page. The document here counts
 * what a browser pays for: a style pass is a computed read after a write, and
 * a write on <html> puts the whole page in that pass.
 */
function fakeDocument(tokens: Record<string, string>) {
    const cost = { passes: 0, rootWrites: 0, dirty: true };
    const element = (root = false) => {
        const style = { display: "" } as Record<string, string>;
        let color = "";
        Object.defineProperty(style, "color", {
            get: () => color,
            set: (v: string) => {
                color = v;
                cost.dirty = true;
                if (root) cost.rootWrites++;
            },
        });
        return { style, append: () => { cost.dirty = true; } };
    };
    const documentElement = element(true);
    const doc = { documentElement, body: element(), createElement: () => element() };
    const flush = () => {
        if (cost.dirty) cost.passes++;
        cost.dirty = false;
    };
    const getComputedStyle = (el: ReturnType<typeof element>) => ({
        get color() {
            flush();
            const name = /var\((--[\w-]+)\)/.exec(el.style.color!)?.[1];
            return (name && tokens[name]) || "rgb(1, 2, 3)";
        },
        getPropertyValue: (p: string) => {
            flush();
            return tokens[p] ?? "";
        },
    });
    return { doc, getComputedStyle, cost };
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe("the palette's read of the theme", () => {
    it("takes one style pass for every token, and writes nothing on <html>", async () => {
        const tokens: Record<string, string> = {
            "--viz-fourier": "rgb(255, 0, 0)",
            "--viz-chebyshev": "rgb(0, 255, 0)",
            "--viz-legendre": "rgb(0, 0, 255)",
            "--viz-amber": "rgb(255, 255, 0)",
            "--background": "rgb(255, 255, 255)",
        };
        const { doc, getComputedStyle, cost } = fakeDocument(tokens);
        vi.stubGlobal("document", doc);
        vi.stubGlobal("window", { getComputedStyle });
        vi.stubGlobal("getComputedStyle", getComputedStyle);
        const { resolveVizColors, tokenHex, VIZ_COLORS } = await import("./colors");
        resolveVizColors();
        expect(tokenHex("--background")).toBe("#ffffff");

        // A theme press: the tokens change under the page.
        Object.assign(tokens, { "--viz-fourier": "rgb(0, 0, 0)", "--background": "rgb(17, 17, 17)" });
        cost.dirty = true;
        cost.passes = 0;
        cost.rootWrites = 0;
        resolveVizColors();
        expect(tokenHex("--background")).toBe("#111111");
        expect({ passes: cost.passes, rootWrites: cost.rootWrites }).toEqual({ passes: 1, rootWrites: 0 });
        expect([VIZ_COLORS.fourier, VIZ_COLORS.chebyshev, VIZ_COLORS.legendre, VIZ_COLORS.amber, VIZ_COLORS.golden])
            .toEqual(["#000000", "#00ff00", "#0000ff", "#ffff00", "#ffff00"]);
    });

    it("a token that is not set leaves the authored colour", async () => {
        const { doc, getComputedStyle } = fakeDocument({});
        vi.stubGlobal("document", doc);
        vi.stubGlobal("window", { getComputedStyle });
        vi.stubGlobal("getComputedStyle", getComputedStyle);
        const { resolveVizColors, VIZ_COLORS } = await import("./colors");
        resolveVizColors();
        expect(VIZ_COLORS.fourier).toBe("#bf4040");
    });
});
