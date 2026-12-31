import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { ENTRY, stubGallery } from "./fixtures/gallery";
import { CONTOUR_JOB, IMAGE_JOB, waitForJob } from "./fixtures/jobs";
import { seededViz } from "./fixtures/seed";

/**
 * A page's first load: what it asks for, when, and what the screen shows while
 * it waits. Every gate is a count, an order or a size, never a time, and is read
 * on the production bundle (the suite's own preview on :4190, or
 * `OD19_LOAD_PROD`).
 */
const PROD = process.env.OD19_LOAD_PROD ?? "http://localhost:4190";
const ENTRY_SCRIPT = /\/app\/index-[^/]*\.js$/;

const PAGES = [
    { path: "/paper", chunk: /\/PaperView-[^/]*\.js$/, math: true, faces: 3 },
    { path: "/gallery", chunk: /\/GalleryView-[^/]*\.js$/, math: false, faces: 2 },
    { path: "/morph", chunk: /\/FourierMorphDemo-[^/]*\.js$/, math: false, faces: 2 },
    { path: "/visualize", chunk: /\/VisualizationView-[^/]*\.js$/, math: true, faces: 2 },
];

/** The entry script the document names. */
function entryOf(html: string): string {
    return /<script type="module"[^>]* src="([^"]+)"/.exec(html)![1]!;
}

test.describe("the document", () => {
    for (const { path, chunk, math, faces } of PAGES) {
        test(`${path}: asks for its page's code and styles before any script has run`, async ({ page }) => {
            const asked: string[] = [];
            page.on("request", (r) => asked.push(new URL(r.url()).pathname));
            const entry = entryOf(await (await page.request.get(PROD + path)).text());
            // The entry never arrives, so nothing it would import is asked for.
            await page.route(PROD + entry, (r) => r.abort());
            await page.goto(PROD + path, { waitUntil: "load" });
            expect(asked.filter((u) => chunk.test(u))).toHaveLength(1);
            // A page without math asks for none of KaTeX.
            expect(asked.some((u) => /katex/i.test(u))).toBe(math);
            // Roman and bold everywhere; the italic where the first screen's text is set in it,
            // or the paper's lines wrap again as it arrives (a shift of 0.25 on a phone).
            expect(asked.filter((u) => /\/cmun[^/]*\.woff2$/.test(u))).toHaveLength(faces);
        });
    }

    test("a page's files are asked for once each", async ({ page }) => {
        const asked = new Map<string, number>();
        page.on("request", (r) => {
            const u = new URL(r.url()).pathname;
            if (u.startsWith("/app/")) asked.set(u, (asked.get(u) ?? 0) + 1);
        });
        await page.goto(`${PROD}/paper`, { waitUntil: "load" });
        await expect(page.locator(".paper-section").first()).toBeVisible();
        expect([...asked].filter(([, n]) => n > 1)).toEqual([]);
        // The page's own files all have the name the headers file keeps for good.
        expect([...asked.keys()].some((u) => ENTRY_SCRIPT.test(u))).toBe(true);
    });

    test("the paper fetches no face for a glyph the face does not have", async ({ page }) => {
        const faces: string[] = [];
        page.on("request", (r) => r.url().endsWith(".woff2") && faces.push(r.url().split("/").pop()!));
        await page.goto(`${PROD}/paper`, { waitUntil: "load" });
        await expect(page.locator(".fourier-f").first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        // Fraunces and the bold italic are named for the title's ℱ and hold no such glyph.
        expect(faces.filter((f) => /^(fraunces|cmunbi|.*-ext)/.test(f))).toEqual([]);
        expect(faces.length).toBeGreaterThan(0);
    });

    test("only files named by their content are kept for good", async () => {
        const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
        const kept = [...headers.matchAll(/^(\/\S+)\n(?:[ \t]+.*\n)*?[ \t]+Cache-Control:.*immutable/gm)].map((m) => m[1]);
        expect(kept).toEqual(["/app/*"]);
    });

    test("the faces it preloads are small and are the ones the page draws", async ({ page }) => {
        const warnings: string[] = [];
        page.on("console", (m) => m.type() === "warning" && /preload/.test(m.text()) && warnings.push(m.text()));
        await page.goto(`${PROD}/paper`, { waitUntil: "load" });
        await expect(page.locator(".paper-section").first()).toBeVisible();
        const faces = await page.evaluate(async () => {
            await document.fonts.ready;
            const urls = [...document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="font"]')].map((l) => l.href);
            const sizes = await Promise.all(urls.map(async (u) => (await (await fetch(u)).arrayBuffer()).byteLength));
            return sizes;
        });
        expect(faces).toHaveLength(3);
        // 157 kB in three before they were cut to the first screen's glyphs.
        expect(faces.reduce((a, b) => a + b, 0)).toBeLessThan(84_000);
        await page.waitForTimeout(4000); // Chrome names an unused preload a few seconds after load.
        expect(warnings).toEqual([]);
    });
});

test.describe("the first paint", () => {
    const VIEWPORTS = [
        { name: "a desk", use: { viewport: { width: 1440, height: 900 } } },
        { name: "a phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
        { name: "a phone on its side", use: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true } },
    ];
    /** The centre and size of the mark on screen. */
    const mark = (page: Page, sel: string) =>
        page.locator(sel).last().evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2, size: r.width };
        });

    for (const { name, use } of VIEWPORTS) {
        test.describe(name, () => {
            test.use(use);
            for (const path of ["/gallery", `/v/${seededViz().slug}`]) {
                test(`${path.split("/")[1]}: the ground and the mark stand before any script, where the folded dock holds it`, async ({ page }) => {
                    const entry = entryOf(await (await page.request.get(PROD + path)).text());
                    let release = () => {};
                    const held = new Promise<void>((r) => (release = r));
                    await page.route(PROD + entry, async (r) => {
                        await held;
                        await r.continue();
                    });
                    await page.goto(PROD + path, { waitUntil: "commit" });
                    await expect(page.locator(".boot-mark")).toBeVisible();
                    // The browser has painted it: the first contentful paint is on record.
                    await expect
                        .poll(() => page.evaluate(() => performance.getEntriesByName("first-contentful-paint").length))
                        .toBe(1);
                    const before = await mark(page, ".boot-mark");
                    release();
                    await expect(page.locator(".app-dock")).toBeVisible();
                    await expect(page.locator(".boot-mark")).toHaveCount(0);
                    await expect
                        .poll(async () => {
                            const after = await mark(page, ".app-dock .fourier-mark");
                            return Math.max(Math.abs(after.x - before.x), Math.abs(after.y - before.y), Math.abs(after.size - before.size));
                        })
                        .toBeLessThan(1);
                });
            }
        });
    }
});

test.describe("the gallery", () => {
    const FEATURED = { ...ENTRY, slug: "gilded-crane-orbit-two", image_slug: "img-gilded-crane", title: "Gilded crane orbit", tier: "featured" };
    const MANY = Array.from({ length: 9 }, (_, i) => ({ ...ENTRY, slug: `amber-fox-spiral-${i}`, title: `Amber fox ${i}` }));

    for (const [name, width, height] of [["a desk", 1440, 900], ["a phone", 390, 844]] as const) {
        test(`on ${name}: the first page and a search land without moving the page`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.addInitScript(() => {
                const w = window as unknown as { __shift: number; __least: number };
                w.__shift = 0;
                w.__least = Infinity;
                new PerformanceObserver((l) => {
                    for (const e of l.getEntries()) w.__shift += (e as unknown as { value: number }).value;
                }).observe({ type: "layout-shift", buffered: true });
            });
            await stubGallery(page, [FEATURED, ...MANY]);
            await page.route("**/api/visualizations?**", async (route) => {
                await new Promise((r) => setTimeout(r, 600));
                await route.fallback();
            });
            await page.goto(`${PROD}/gallery`);
            await expect(page.getByRole("heading", { name: "Featured" })).toBeVisible();
            await expect(page.locator(".gallery-card")).toHaveCount(10);
            await page.waitForTimeout(600);
            const shift = () => page.evaluate(() => (window as unknown as { __shift: number }).__shift);
            expect(await shift()).toBeLessThan(0.01);

            // The cards stay on screen while a search is on its way.
            await page.evaluate(() => {
                const w = window as unknown as { __least: number };
                const watch = () => {
                    w.__least = Math.min(w.__least, document.querySelectorAll(".gallery-card").length);
                    requestAnimationFrame(watch);
                };
                watch();
            });
            const answered = page.waitForResponse((r) => new URL(r.url()).searchParams.get("q") === "amber");
            await page.getByPlaceholder("Search titles and tags").fill("amber");
            await answered;
            await page.waitForTimeout(600);
            expect(await page.evaluate(() => (window as unknown as { __least: number }).__least)).toBe(10);
            expect(await shift()).toBeLessThan(0.01);
        });
    }
});

test.describe("a saved piece and a shared link", () => {
    test("open on the saved outline: its details and outline are asked for together, and nothing is extracted again", async ({ page }) => {
        const { slug } = seededViz();
        const order: string[] = [];
        page.on("request", (r) => /\/api\/(images|contours|visualizations)\//.test(r.url()) && r.method() === "GET" && order.push(new URL(r.url()).pathname));
        const extractions: string[] = [];
        await page.route(IMAGE_JOB, (r) => (extractions.push(r.request().url()), r.fallback()));
        // The picture's details are held: the outline does not wait for them.
        let release = () => {};
        const held = new Promise<void>((r) => (release = r));
        await page.route(/\/api\/images\/[^/]+$/, async (r) => {
            await held;
            await r.continue();
        });
        const outline = page.waitForRequest(/\/api\/contours\/[0-9a-f]+$/);
        const job = waitForJob(page, "contours");
        await page.goto(`${PROD}/s/${slug}`);
        await outline;
        release();
        const { post } = await job;
        await expect(page).toHaveURL(new RegExp(`/v/${slug}`));
        expect(extractions).toEqual([]);
        // `/s` learned which page to open from the piece, and that page did not ask again.
        expect(order.filter((p) => p === `/api/visualizations/${slug}`)).toHaveLength(1);
        // The first view is the epicycles; the bases are not computed or sent for it.
        expect(Object.keys(post.request().postDataJSON() as object)).toEqual(["epicycles"]);
    });

    test("a polynomial basis is fetched when it is chosen, once", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const asked: { bases?: { families: string[] } }[] = [];
        await page.route(CONTOUR_JOB, (r) => (asked.push(r.request().postDataJSON() as object), r.fallback()));
        const first = waitForJob(page, "contours");
        await page.goto(`${PROD}/v/${seededViz().slug}`);
        await first;
        const sums = waitForJob(page, "contours");
        await page.getByRole("button", { name: "Chebyshev" }).click();
        await sums;
        expect(asked).toHaveLength(2);
        expect(Object.keys(asked[1]!)).toEqual(["bases"]);
        expect(asked[1]!.bases!.families).toEqual(["chebyshev"]);
        await page.getByRole("button", { name: "Legendre" }).click();
        await page.waitForTimeout(1500);
        expect(asked).toHaveLength(2);
    });
});
