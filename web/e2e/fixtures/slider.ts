import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Canon F2 (restraint, C-15/C-18): a number has one control, its slider, and a
 * readout beside the label. Specs read and set a value through the slider's
 * own keyboard contract (Home, then arrow steps), the way a person without a
 * pointer does.
 */
export function slider(scope: Page | Locator, name: string | RegExp): Locator {
    return scope.getByRole("slider", { name, exact: typeof name === "string" });
}

export async function sliderValue(control: Locator): Promise<number> {
    return Number(await control.getAttribute("aria-valuenow"));
}

const EPS = 1e-9;

export async function setSlider(control: Locator, value: number): Promise<void> {
    await control.focus();
    let now = await sliderValue(control);
    const up = value > now;
    for (let guard = 0; guard < 1000 && (up ? now < value - EPS : now > value + EPS); guard++) {
        await control.press(up ? "ArrowRight" : "ArrowLeft");
        now = await sliderValue(control);
    }
    expect(Math.abs(now - value), `slider at ${now}, asked for ${value}`).toBeLessThan(EPS + 1e-6);
}

/** The value as the row writes it beside its label. */
export function readout(scope: Page | Locator, name: string | RegExp): Locator {
    // `has` is read inside each row, so the inner locator is rooted at the page.
    const page = "page" in scope ? scope.page() : scope;
    return scope.locator("[data-control-row]", { has: slider(page, name) }).locator("[data-row-readout]");
}

/**
 * The row a slider sits in. Glass's scrubber draws its handle as the fill's
 * leading edge, so the thumb element has no box of its own; a spec that waits
 * for a slider to show waits for its row.
 */
export function controlRow(scope: Page | Locator, name: string | RegExp): Locator {
    const page = "page" in scope ? scope.page() : scope;
    return scope.locator("[data-control-row]", { has: slider(page, name) });
}

/**
 * A slider at rest: its value has held for a quarter second and nothing on it
 * is gliding (the page's first compute moves Harmonics to Auto's count).
 */
export async function sliderAtRest(root: Locator): Promise<void> {
    await root.evaluate(
        (el) =>
            new Promise<void>((done) => {
                const value = () => el.querySelector("[role=slider]")?.getAttribute("aria-valuenow");
                let last = value();
                let since = performance.now();
                const tick = () => {
                    const now = value();
                    const gliding = el.getAnimations({ subtree: true }).some((a) => a.playState === "running");
                    if (now !== last || gliding) {
                        last = now;
                        since = performance.now();
                    }
                    if (performance.now() - since > 250) done();
                    else requestAnimationFrame(tick);
                };
                tick();
            }),
    );
}
