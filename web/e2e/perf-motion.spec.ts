import { expect, test, type Page } from "@playwright/test";
import { EQUATION_JOB, stubJob } from "./fixtures/jobs";

/**
 * What a scroll, a sweep and a page change cost, held by count (renders,
 * elements) and not by milliseconds, so a busy machine cannot turn them.
 */

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** Counts the renders of the first mounted component of this name from now on. */
async function countRenders(page: Page, name: string): Promise<() => Promise<number>> {
    await page.evaluate((name) => {
        type VNode = { component?: Instance | null; children?: unknown; suspense?: { activeBranch?: VNode } | null };
        type Instance = { type: { __name?: string }; render: (...a: unknown[]) => unknown; subTree: VNode };
        const find = (v: VNode | null | undefined): Instance | null => {
            if (!v) return null;
            if (v.component) return v.component.type.__name === name ? v.component : find(v.component.subTree);
            if (v.suspense) return find(v.suspense.activeBranch);
            if (!Array.isArray(v.children)) return null;
            for (const child of v.children) {
                const hit = child && typeof child === "object" ? find(child as VNode) : null;
                if (hit) return hit;
            }
            return null;
        };
        const hit = find((document.querySelector("#app") as unknown as { _vnode: VNode })._vnode);
        if (!hit) throw new Error(`${name} is not mounted`);
        const counts = ((window as unknown as { __renders: Record<string, number> }).__renders ??= {});
        counts[name] = 0;
        const render = hit.render;
        hit.render = function (this: unknown, ...args: unknown[]) {
            counts[name]!++;
            return render.apply(this, args);
        };
    }, name);
    return () => page.evaluate((name) => (window as unknown as { __renders: Record<string, number> }).__renders[name]!, name);
}

async function openPaper(page: Page, query = "") {
    await page.goto(`/paper${query}`);
    await expect(page.locator(".paper-window-section").first()).toBeVisible({ timeout: 60_000 });
    // Every section ahead has filled, and the dock has folded.
    await expect(page.locator(".paper-window-section[data-filling]")).toHaveCount(0, { timeout: 30_000 });
    await page.waitForTimeout(500);
}

/** Scrolls the paper `px` a frame for `frames` frames. */
function scrollBy(page: Page, frames: number, px: number) {
    return page.evaluate(
        async ([frames, px]) => {
            const port = document.querySelector(".paper-scroll")!;
            for (let i = 0; i < frames; i++) {
                port.scrollTop += px;
                await new Promise((r) => requestAnimationFrame(r));
            }
        },
        [frames, px] as const,
    );
}

/** What paints a ground fixed to the viewport inside the page's scroller. */
function fixedGrounds(page: Page, scroller: string) {
    return page.locator(scroller).evaluate((port) =>
        [port, ...port.querySelectorAll("*")]
            .filter((el) => {
                const s = getComputedStyle(el);
                return s.display !== "none" && s.backgroundAttachment.includes("fixed");
            })
            .map((el) => el.className),
    );
}

test.describe("a scroll of the paper", () => {
    test("renders the progress line, not the dock or the view", async ({ page }) => {
        await openPaper(page);
        await scrollBy(page, 20, 20); // off the top, and past the dock's fold
        await page.waitForTimeout(1200);
        const dock = await countRenders(page, "AppDock");
        const view = await countRenders(page, "PaperView");
        const line = await countRenders(page, "DockProgressRim");
        await scrollBy(page, 60, 4);
        expect(await line()).toBeGreaterThan(40);
        expect(await dock()).toBeLessThanOrEqual(2);
        // The view renders when the window's range or the section read changes.
        expect(await view()).toBeLessThanOrEqual(8);
    });
});

test.describe("the phone's grounds", () => {
    test.use(PHONE);

    test("/paper: no ground is fixed to the viewport; the band's lines are the shell's", async ({ page }) => {
        await openPaper(page);
        await scrollBy(page, 10, 40);
        expect(await fixedGrounds(page, ".paper-scroll")).toEqual([]);
        const [shell, band, clip] = await page.evaluate(() => {
            const read = (sel: string) => {
                const el = document.querySelector(sel)!;
                const r = el.getBoundingClientRect();
                const s = getComputedStyle(el);
                return { x: r.x, y: r.y, w: r.width, h: r.height, image: s.backgroundImage, size: s.backgroundSize, at: s.backgroundPosition };
            };
            const ground = document.querySelector(".floating-toc-ground")!.getBoundingClientRect();
            const toc = document.querySelector(".floating-toc")!.getBoundingClientRect();
            return [read(".app-shell > .paper-grid"), read(".floating-toc-sheet.paper-grid"), [ground.top - toc.top, ground.bottom - toc.bottom]];
        });
        expect(band).toEqual(shell);
        expect(clip).toEqual([0, 0]);
    });

    test("/morph: no ground is fixed to the viewport", async ({ page }) => {
        await page.goto("/morph");
        await expect(page.locator(".stage-column")).toBeVisible();
        expect(await fixedGrounds(page, "main")).toEqual([]);
    });

    test("a long section fills in parts ahead of the reader, and is whole at rest", async ({ page }) => {
        const LONG = "sturm-liouville-theory";
        await openPaper(page);
        // Start two views and more above it, by the paper's own order.
        await page.evaluate((id) => {
            const seen: number[] = [];
            (window as unknown as { __parts: number[] }).__parts = seen;
            const root = document.querySelector(".paper-window-root")!;
            const size = (n: Node) => (n instanceof Element ? 1 + n.querySelectorAll("*").length : 0);
            new MutationObserver((records) => {
                let added = 0;
                for (const r of records) for (const n of r.addedNodes) if (n.parentElement?.closest(`[data-paper-window-id="${id}"]`) || (n as Element).querySelector?.(`#${id}`)) added += size(n);
                if (added) seen.push(added);
            }).observe(root, { childList: true, subtree: true });
        }, LONG);
        const section = page.locator(`#${LONG}`);
        await expect(async () => {
            await scrollBy(page, 10, 120);
            expect(await section.count()).toBe(1);
        }).toPass({ timeout: 90_000, intervals: [30] });
        await expect(page.locator(".paper-window-section[data-filling]")).toHaveCount(0, { timeout: 30_000 });
        const parts = await page.evaluate(() => (window as unknown as { __parts: number[] }).__parts);
        const total = await section.evaluate((el) => el.querySelectorAll("*").length);
        expect(total).toBeGreaterThan(5_000);
        expect(parts.length).toBeGreaterThan(4);
        // Its largest single block, one theorem, is about 3,250 elements.
        expect(Math.max(...parts)).toBeLessThan(3_600);
        expect(await page.locator(`[data-paper-window-id="${LONG}"]`).evaluate((el) => (el as HTMLElement).style.minBlockSize)).toBe("");
    });
});

test.describe("the convergence sweep", () => {
    test("renders its timeline about ten times a second, and the thumb still travels", async ({ page }) => {
        const N = 12;
        const x = Array.from({ length: 200 }, (_, i) => (i / 200) * 2 * Math.PI);
        const y = x.map((v) => (v < Math.PI ? 1 : -1));
        await stubJob(page, EQUATION_JOB, {
            status: "ok", tier: "symbolic", latex: "f", latex_sigma: "f",
            coefficients: Array.from({ length: N + 1 }, (_, n) => ({ n, coefficient_re: 0, coefficient_im: n % 2 ? -2 / (Math.PI * n) : 0, amplitude: n % 2 ? 4 / (Math.PI * n) : 0, phase: 0 })),
            original_points: { x, y }, reconstructed_points: { x, y }, energy_captured: 0.97, effective_n: N,
        });
        await page.route("**/api/equations/simplify", (route) => route.fulfill({ json: { latex: "f", energy_captured: 0.97, term_count: N } }));
        await page.goto("/equation");
        const thumb = page.getByRole("slider", { name: "Convergence sweep position" });
        await expect(thumb).toBeVisible({ timeout: 60_000 });
        await page.waitForTimeout(500);
        const renders = await countRenders(page, "FourierTimeline");
        const { ms, places } = await page.evaluate(async () => {
            const el = document.querySelector('[role="slider"][aria-label="Convergence sweep position"]')!;
            const places = new Set<number>();
            const t0 = performance.now();
            while (performance.now() - t0 < 2000) {
                places.add(Math.round(el.getBoundingClientRect().x * 10));
                await new Promise((r) => requestAnimationFrame(r));
            }
            return { ms: performance.now() - t0, places: places.size };
        });
        const n = await renders();
        expect(n).toBeGreaterThan(5);
        // One an interval, one at each turn, one for the interval under way.
        expect(n).toBeLessThanOrEqual(ms / 100 + 3);
        // Between two values the thumb glides: it stands in more places than it was given.
        expect(places).toBeGreaterThan(n * 1.5);
    });
});
