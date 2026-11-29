/**
 * LAST-TEN F-01: the stage's view geometry (pinch, wheel, pan, limits).
 */
import { describe, expect, it } from "vitest";

import {
    IDENTITY_VIEW,
    ZOOM_MAX,
    applyView,
    approach,
    clampView,
    composeView,
    stageBox,
    isAtRest,
    linkOfView,
    overshoot,
    viewOfLink,
    resistance,
    zoomAbout,
} from "./stage-view";

const W = 800, H = 600;

describe("zoomAbout", () => {
    it("keeps the focal point under the fingers", () => {
        const v = zoomAbout(IDENTITY_VIEW, 2, 300, 200);
        expect(applyView(v, 300, 200)).toEqual([300, 200]);
        expect(v.k).toBe(2);
    });
});

describe("clampView", () => {
    it("the fit is the only resting view at k = 1", () => {
        expect(clampView({ k: 1, x: 40, y: -30 }, W, H)).toEqual({ k: 1, x: 0, y: 0 });
    });
    it("a zoomed drawing keeps covering the stage", () => {
        const c = clampView({ k: 2, x: 100, y: -2000 }, W, H);
        expect(c).toEqual({ k: 2, x: 0, y: H * (1 - 2) });
    });
    it("zoom is held in [1, ZOOM_MAX]", () => {
        expect(clampView({ k: 0.5, x: 0, y: 0 }, W, H).k).toBe(1);
        expect(clampView({ k: 40, x: 0, y: 0 }, W, H).k).toBe(ZOOM_MAX);
    });
});

describe("rubber band", () => {
    it("resists more the further past the limit", () => {
        expect(resistance(0, 100)).toBe(1);
        expect(resistance(50, 100)).toBeLessThan(1);
        expect(resistance(200, 100)).toBeLessThan(resistance(50, 100));
    });
    it("measures the overshoot per channel", () => {
        const o = overshoot({ k: 1, x: 30, y: 0 }, W, H);
        expect(o.x).toBe(30);
        expect(o.y).toBe(0);
        expect(isAtRest({ k: 1, x: 30, y: 0 }, W, H)).toBe(false);
        expect(isAtRest(IDENTITY_VIEW, W, H)).toBe(true);
    });
    it("settles toward the target frame-rate independently", () => {
        const a = approach({ k: 1, x: 100, y: 0 }, IDENTITY_VIEW, 16, 70);
        const b = approach(approach({ k: 1, x: 100, y: 0 }, IDENTITY_VIEW, 8, 70), IDENTITY_VIEW, 8, 70);
        expect(a.x).toBeCloseTo(b.x, 6);
        expect(a.x).toBeLessThan(100);
    });
});

describe("composeView", () => {
    const base = {
        cx: 0, cy: 0, scale: 10,
        toScreen: (x: number, y: number): [number, number] => [W / 2 + x * 10, H / 2 - y * 10],
        screenX: (x: number) => W / 2 + x * 10,
        screenY: (y: number) => H / 2 - y * 10,
    };
    it("returns the fitted transform at the identity", () => {
        expect(composeView(base, IDENTITY_VIEW, W, H)).toBe(base);
    });
    it("maps the stage centre back to the data point under it", () => {
        const v = zoomAbout(IDENTITY_VIEW, 2, 600, 300);
        const c = composeView(base, v, W, H);
        const [sx, sy] = c.toScreen(c.cx, c.cy);
        expect(sx).toBeCloseTo(W / 2, 6);
        expect(sy).toBeCloseTo(H / 2, 6);
        expect(c.scale).toBe(20);
    });
    it("maps one axis at a time exactly as the pair does", () => {
        const c = composeView(base, zoomAbout(IDENTITY_VIEW, 2.5, 410, 220), W, H);
        for (const [x, y] of [[0, 0], [3, -7], [-12.5, 4.25]] as const) {
            const [sx, sy] = c.toScreen(x, y);
            expect(c.screenX(x)).toBe(sx);
            expect(c.screenY(y)).toBe(sy);
        }
    });
});

describe("the view in a link", () => {
    const O = [W / 2, H / 2 - 40] as const;

    it("the fit is no link", () => {
        expect(linkOfView(IDENTITY_VIEW, O, 600)).toBeNull();
    });

    it("a zoomed view round-trips through its link", () => {
        const v = clampView(zoomAbout(IDENTITY_VIEW, 3, 500, 200), W, H);
        const link = linkOfView(v, O, 600)!;
        expect(link.z).toBeCloseTo(3, 9);
        const back = viewOfLink(link, O, 600);
        expect(back.k).toBeCloseTo(v.k, 9);
        expect(back.x).toBeCloseTo(v.x, 6);
        expect(back.y).toBeCloseTo(v.y, 6);
    });

    it("names the same point of the drawing on a stage of another size", () => {
        // The drawing's point under the fit's centre, in drawings, is the same on both stages.
        const link = { z: 2, c: [0.1, -0.05] as [number, number] };
        for (const [o, unit] of [[[400, 260], 600], [[195, 300], 360]] as const) {
            const v = viewOfLink(link, o, unit);
            const px = (o[0] - v.x) / v.k;
            const py = (o[1] - v.y) / v.k;
            expect((px - o[0]) / unit).toBeCloseTo(0.1, 9);
            expect(-(py - o[1]) / unit).toBeCloseTo(-0.05, 9);
        }
    });
});

/**
 * FORTY-SIXTH H (FORTY-NINTH: "the background image is far too zoomed in"):
 * the stage fitted the outline's box, so a picture larger than its outline was
 * magnified past the stage and cropped (the giraffe's outline is 48 % of its
 * picture's width). While the picture shows, the fitted box holds the whole
 * picture, and the outline keeps its place in it.
 */
describe("stageBox", () => {
    // The giraffe at the web's defaults: a 1024x576 picture, its outline off-centre and narrow.
    const picture = { minX: -512, maxX: 512, minY: -288, maxY: 288 };
    const outline = { minX: -302, maxX: 193, minY: -252, maxY: 276 };

    it("holds the whole picture while the picture shows", () => {
        expect(stageBox(outline, picture, 1)).toEqual(picture);
    });

    it("is the outline's own box with the picture off or unknown", () => {
        expect(stageBox(outline, picture, 0)).toEqual(outline);
        expect(stageBox(outline, null, 1)).toEqual(outline);
    });

    it("glides between the two on the layer's fade", () => {
        const half = stageBox(outline, picture, 0.5);
        expect(half.minX).toBeCloseTo(-407);
        expect(half.maxX).toBeCloseTo(352.5);
        expect(half.minY).toBeCloseTo(-270);
        expect(half.maxY).toBeCloseTo(282);
    });

    it("never cuts the outline, even where it runs past the picture's edge", () => {
        const past = { ...outline, minX: -512.5 };
        expect(stageBox(past, picture, 1).minX).toBe(-512.5);
    });
});
