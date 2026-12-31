<script setup lang="ts">
import {
    useKatex,
    PAPER_CONTEXT,
    type PaperContext,
    flattenPaperSections,
    useClickDelegate,
    useSidebarFollow,
    useVirtualSectionWindow,
} from "@mkbabb/latex-paper/vue";
import "@/styles/katex.css";
import "@mkbabb/latex-paper/theme";
import { useSidebarState } from "@mkbabb/glass-ui/sidebar";
import { useDebounceFn, useMediaQuery } from "@vueuse/core";
import PaperTocBar from "./PaperTocBar.vue";
import PaperTocDrawer from "./PaperTocDrawer.vue";
import PaperArticleWindow from "./PaperArticleWindow.vue";
import PaperSearchModal from "./search/PaperSearchModal.vue";
import { PAPER_TOC_KEY, assertSectionRampFits, sectionColorVar, type PaperTocModel } from "./paperToc";
import { REACH_STEPS, useScrollNavigation } from "./useScrollNavigation";
import { createStagedMounts, STAGED_MOUNTS } from "./stagedMounts";
import { placeToOpen, rememberPlace } from "./readingPlace";
import { usePaperSearch } from "./search/usePaperSearch";
// One specifier, one import — the type used to arrive on a second `import type`
// line from the same module (`no-duplicate-imports`, TS6133 when it fell dead).
import {
    paperSections,
    labelMap,
    pageMap,
    extractedMacros,
    type PaperSectionData,
} from "@/lib/paperContent";
import { ref, computed, provide, onBeforeUnmount, onMounted, onUnmounted, nextTick, watch } from "vue";
import { Button } from "@mkbabb/glass-ui/button";
import { Card } from "@mkbabb/glass-ui/card";
import { usePageScroll } from "@/composables/usePageScroll";
import { Undo2 } from "@lucide/vue";
import { useRoute, useRouter } from "vue-router";
import { isOwnWrite, pageOf, rawOf, writeParams } from "@/lib/urlState";

// ── KaTeX with app-specific macros ─────────────────────────
const macros: Record<string, string> = {
    ...extractedMacros,
    "\\deriv": "\\mathrm{d}",
    "\\ihat": "\\boldsymbol{\\hat{\\imath}}",
    "\\jhat": "\\boldsymbol{\\hat{\\jmath}}",
    "\\khat": "\\boldsymbol{\\hat{k}}",
    "\\ehat": "\\boldsymbol{\\hat{e}}",
    "\\dott": "\\boldsymbol{\\cdot}",
    "\\leftrightarrow": "\\longleftrightarrow",
    "\\Leftrightarrow": "\\Longleftrightarrow",
};

const { renderInline, renderDisplay, renderTitle } = useKatex(macros);

const scrollContainer = ref<HTMLElement | null>(null);
const sectionWindowRoot = ref<HTMLElement | null>(null);
const sectionStartOffsetPx = ref(0);
const scrollViewportHeightPx = ref(0);
const sidebarNavEl = ref<HTMLElement | null>(null);
const baseUrl = import.meta.env.BASE_URL;
const flatSections = flattenPaperSections(paperSections);

// ── Build PaperContext and wire up tracking ────────────────
let _scrollTo: (id: string) => void = () => {};

const paperContext: PaperContext = {
    sections: paperSections,
    labelMap,
    renderInline,
    renderDisplay,
    renderTitle,
    assetBase: `${baseUrl}assets/`,
    scrollToId: (id) => _scrollTo(id),
};

provide(PAPER_CONTEXT, paperContext);

/** The lg breakpoint the sidebar and the floating ToC split on (UIA-F-22). */
const isDesktop = useMediaQuery("(min-width: 1024px)");

/** How far ahead of the reader, each way, a section is mounted. On a phone it is
 *  two views, so a flick stays over drawn paper while the sections ahead fill
 *  in idle slices (`stagedMounts.ts`). Read at each scroll, as the port resizes. */
const lead = () => (isDesktop.value ? 720 : Math.max(720, scrollViewportHeightPx.value * 2));

/** How much of that lead the window mounts, from 0 (what is in view) to `REACH_STEPS`. */
let reach = REACH_STEPS;

const {
    visibleItems,
    topSpacerPx,
    bottomSpacerPx,
    measureSection,
    ensureTargetWindow: ensureWindow,
    getOffsetFor,
    activeId,
    activeRootId,
    recalculate,
} = useVirtualSectionWindow({
    items: flatSections,
    scrollContainer,
    // §0hz.paper.1: the window is symmetric, so a figure scrolled back up into
    // view has mounted and decoded before it is on screen (240px above was a
    // frame or two late at 390). It needs latex-paper 0.3.1, whose window
    // records a section's height only once the browser has rendered it: with
    // 0.3.0 a section mounted this far ahead was still skipped by
    // `content-visibility`, its placeholder height went into the spacers, and
    // the content jumped by up to 2786px at 1440 when it left the window.
    // The window reads these each time it is worked out. A far jump narrows them
    // and widens them again a step a frame (`setReach`), what is below the target first.
    get overscanBeforePx() {
        return reach < 2 ? 0 : lead();
    },
    get overscanAfterPx() {
        return Math.min(1, reach / 2) * lead();
    },
    leadingOffsetPx: sectionStartOffsetPx,
    get warmTargetBefore() {
        return Math.max(0, reach - 1);
    },
    get warmTargetAfter() {
        return reach;
    },
});

const stagedMounts = createStagedMounts({
    topOf: (item) => getOffsetFor(item.id),
    heightOf: (item) => {
        const next = flatSections[item.index + 1];
        const from = getOffsetFor(item.id);
        const to = next ? getOffsetFor(next.id) : null;
        return from === null || to === null ? item.estimatedHeight : to - from;
    },
    view: () => {
        const top = (scrollContainer.value?.scrollTop ?? 0) - sectionStartOffsetPx.value;
        return { top, bottom: top + (scrollContainer.value?.clientHeight ?? window.innerHeight) };
    },
});
provide(STAGED_MOUNTS, stagedMounts);

/** A jump's window: its sections, and any still filling, are mounted whole, for the landing is measured from them. */
function ensureTargetWindow(id: string) {
    stagedMounts.whole();
    ensureWindow(id);
}

useClickDelegate({
    container: scrollContainer,
    selector: ".paper-ref",
    attribute: "data-ref",
    resolve: (refKey) => {
        const info = labelMap[refKey];
        if (!info) return null;
        return info.anchorId ?? info.elementId ?? info.sectionId;
    },
    scrollTo: (id) => _scrollTo(id),
});

/**
 * X·F F.W3 `.c` — `★NAV-1`: the map from a NON-section destination back to the
 * flat section that holds it.
 *
 * `labelMap` already knows this — every entry carries `sectionId` beside its
 * `anchorId`/`elementId` — and the app threw it away at exactly the moment it
 * was needed: `useClickDelegate`'s `resolve` above returns
 * `anchorId ?? elementId ?? sectionId`, i.e. it hands the navigator the precise
 * target and drops the only thing that could mount it. The virtual window is
 * keyed on sections, so without the owner an element id reached a `getOffsetFor`
 * that returned null and an `ensureTargetWindow` that returned immediately —
 * the silent no-op the row measured at 71/164 `\ref`-family uses and 66/374
 * search entries.
 *
 * Built once, over every spelling a destination can arrive as: the label key
 * itself (search entries take `thm.label`/`fig.label` as their id), the anchor
 * and the element id. Section destinations never reach here — they resolve in
 * the layout, which is path (1) of `performScroll`.
 */
const ownerSectionByTargetId = (() => {
    const map = new Map<string, string>();
    for (const [key, info] of Object.entries(labelMap)) {
        if (!info?.sectionId) continue;
        for (const spelling of [key, info.anchorId, info.elementId]) {
            if (spelling && !map.has(spelling)) map.set(spelling, info.sectionId);
        }
    }
    return map;
})();

const { navigateTo, navigateBack, scrollToTop, performScroll, restorePlace, navStack } = useScrollNavigation({
    scrollContainer,
    contentStartOffsetPx: sectionStartOffsetPx,
    activeId,
    ensureTargetWindow,
    getOffsetFor,
    recalculate,
    setReach: (step) => {
        reach = step;
    },
    resolveOwningSection: (id) => ownerSectionByTargetId.get(id) ?? null,
});

// Wire all navigation (TOC clicks, cross-references) through navigateTo
_scrollTo = navigateTo;

const search = usePaperSearch({ sections: paperSections, labelMap, navigateTo });

/**
 * `L/D27` — ⌘K, as four separate defects.
 *
 * It tested `e.key === "k"`, so Shift or a caps-lock user missed it entirely;
 * it opened only the inline dropdown (`isOpen`), which below 1024px lives in
 * the `display:none` sidebar instance where a `focus()` on a boxless input is a
 * no-op — undiscoverable everywhere; it had no dismiss path of its own; and it
 * fired while the user was typing into any other field on the page.
 *
 * `PSM-42`: the footer advertises ↑↓/⏎/esc and omitted the key that got the
 * user there — it does not any more, because the key now lands on the palette
 * whose footer that is.
 */
function isTypingTarget(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    return (
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable
    );
}

function handleGlobalKeydown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.code === "KeyK") {
        // UIA-F-159: ⌘K from the paper's own search field opens the palette
        // with the field's query (the retired Expand control's one job). Any
        // other typing target keeps its keys.
        const fromSearch = (e.target as Element | null)?.closest?.(".paper-search") != null;
        if (isTypingTarget(e.target) && !search.isExpanded.value && !fromSearch) return;
        e.preventDefault();
        search.openPalette();
    }
    // X.F.W14U.paper — the palette's Escape is the dialog's (UIA-F-25: one
    // dismissal owner; Esc collapses and KEEPS the query). A window-level
    // Escape that called `close()` here cleared the query whenever it ran
    // before the palette's own layer (glass `Command`'s, UIA-F-64).
}

const currentPage = ref(pageMap[flatSections[0]?.id] ?? 1);
const paperRootStyle = computed(() =>
    scrollViewportHeightPx.value > 0
        ? { "--paper-scroll-viewport-height": `${scrollViewportHeightPx.value}px` }
        : {},
);
let scrollContainerResizeObserver: ResizeObserver | null = null;

/*
 * Owner, 2026-11-15: "Each page should have state defined in the URL". The
 * section being read is `s=<section id>` (omitted at the paper's first
 * section): a link opens the paper there, and the reading position writes it
 * as the reader goes, by replace (scrolling never fills the history). The
 * clean `/paper` still reopens where this tab last read (`readingPlace.ts`).
 */
const route = useRoute();
const router = useRouter();
const ownPage = pageOf(route);
const isSection = (id: string | undefined): id is string => !!id && flatSections.some((s) => s.id === id);
const linkedSection = rawOf(route.query, "s");
// X.F.W14.u — UIA-F-20: read HERE, synchronously in setup, before the watcher
// below notes the first section, which is the active one at mount.
const opening = placeToOpen(isSection(linkedSection) ? linkedSection : null);

/** Where the scroller last stood (its own scroll event's reading); null until it is first read. */
let readTop: number | null = null;
/** Note the line being read: the section, and how far into it the view's top is. */
function notePlace() {
    const id = activeId.value;
    if (!id || readTop === null) return;
    const start = getOffsetFor(id);
    rememberPlace(readTop <= 0 || start == null ? null : { id, into: Math.round(readTop - sectionStartOffsetPx.value - start) });
}
const writeSection = useDebounceFn((id: string) => {
    writeParams(router, { s: id === flatSections[0]?.id ? undefined : id }, false, ownPage);
}, 400);
// Back and Forward (or a link pasted on the paper) move the reading to its section.
watch(
    () => route.fullPath,
    () => {
        if (isOwnWrite(route.fullPath) || pageOf(route) !== ownPage) return;
        const id = rawOf(route.query, "s");
        const target = isSection(id) ? id : flatSections[0]?.id;
        if (target && target !== activeId.value) performScroll(target);
    },
);

watch(
    activeId,
    (id) => {
        if (!id) return;
        const page = pageMap[id];
        if (page !== undefined) currentPage.value = page;
        writeSection(id);
        notePlace();
    },
    { immediate: true },
);


// ── Reading progress (glass ScrollProgressRim) ───────────────
// Canon F6 (restraint, C-35): the rim is the dock's own border now
// (`AppDock`, through `usePageScroll`); this view writes the progress and the
// hue, and lends the dock its scroller while it is mounted.
// X.F.W14U.paper — UIA-F-157: the hand-rolled 2px hairline (a local
// `.paper-progress-track` running full-bleed under the dock, on the
// `.scroll-progress` recipe plus a JS floor) is glass `ScrollProgressRim`.
// The rim takes its aggregate as a value, so this is the one writer: one rAF
// coalesces a scroll burst into one write of the position the reader
// produced. It owns no clock and no easing of its own (the rim's fill
// transition is the producer's, and its PRM arm zeroes it) — `G-F4-PRM-CLOCK`
// holds: under reduced motion the rim still reads the true position.
const readingProgress = ref(0);
/** Off the top. The template reads this, not the progress, so a scroll never renders the view. */
const scrolled = computed(() => readingProgress.value > 0);
// X-DS DS-F4R-C6: the rim is in the ONE hue of the chapter being read (the
// ToC's `--toc-accent` for that chapter, through the rim's own `stops`), so it
// ties to the rail and the readout, not glass's default rainbow, whose red
// start read as a stray salmon mark at the page's edge. Its geometry is glass's.
const progressRimStops = computed(() => {
    const i = paperSections.findIndex((s) => s.id === activeRootId.value);
    return [sectionColorVar(Math.max(0, i))];
});
const pageScroll = usePageScroll();
watch(progressRimStops, (stops) => { pageScroll.progressStops.value = stops; }, { immediate: true });
let progressRaf = 0;
function writeProgress() {
    progressRaf = 0;
    const s = scrollContainer.value;
    if (!s) return;
    readTop = s.scrollTop;
    const max = s.scrollHeight - s.clientHeight;
    readingProgress.value = max > 0 ? Math.min(1, Math.max(0, readTop / max)) : 0;
    pageScroll.progress.value = readingProgress.value;
}
function onProgressScroll() {
    if (progressRaf) return;
    progressRaf = requestAnimationFrame(writeProgress);
}
function armProgress() {
    const s = scrollContainer.value;
    if (!s) return;
    s.addEventListener("scroll", onProgressScroll, { passive: true });
    pageScroll.routeScroller.value = s;
    writeProgress();
}
function disarmProgress() {
    scrollContainer.value?.removeEventListener("scroll", onProgressScroll);
    if (progressRaf) cancelAnimationFrame(progressRaf);
    progressRaf = 0;
    pageScroll.routeScroller.value = null;
    pageScroll.progress.value = null;
    pageScroll.progressStops.value = undefined;
}

function updateSectionStartOffset() {
    const root = sectionWindowRoot.value;
    const scroller = scrollContainer.value;
    if (!root || !scroller) return;
    sectionStartOffsetPx.value =
        root.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop;
}

function updateScrollViewportHeight() {
    const scroller = scrollContainer.value;
    scrollViewportHeightPx.value = scroller?.clientHeight ?? 0;
}

function registerWindowRoot(el: HTMLElement | null) {
    if (sectionWindowRoot.value === el) return;
    sectionWindowRoot.value = el;
    if (!el) return;
    nextTick(() => {
        updateSectionStartOffset();
        recalculate();
    });
}

function handleWindowResize() {
    updateScrollViewportHeight();
    updateSectionStartOffset();
    recalculate();
}

function bindScrollContainerObserver(scroller: HTMLElement | null) {
    scrollContainerResizeObserver?.disconnect();
    scrollContainerResizeObserver = null;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    scrollContainerResizeObserver = new ResizeObserver(() => {
        updateScrollViewportHeight();
        updateSectionStartOffset();
        recalculate();
    });
    scrollContainerResizeObserver.observe(scroller);
}

// ── The ONE ToC model (COHESION §0o ESC-2, executing §3 D9) ────────────────
// Ruled: one model, owned by the paper view — the highest common ancestor of
// sidebar and body — and provided through a TYPED `InjectionKey`. Before this,
// the same 98-node tree was derived three times across two producers
// (`useTreeIndex` here + `useSidebarState` in each of the two ToC hosts), and
// the winner was decided by nothing. `useSidebarState` wins on measurement: it
// already returns the index, the active/in-chain predicates AND the expansion
// state, which is the whole model; the losing index and the `paperTree.ts`
// adapter that fed it are deleted.
const sidebarState = useSidebarState<PaperSectionData>({
    sections: paperSections,
    activeId: () => activeId.value,
    activeRootId: () => activeRootId.value,
    scrollTo: (id) => navigateTo(id),
    scrollToTop: () => scrollToTop(),
    getChildren: (n) => n.subsections,
});

const tocModel: PaperTocModel = {
    ...sidebarState,
    // `M6` retired: the view reads the ToC element through the model it
    // provides, never through a child's untyped `defineExpose`.
    registerNavEl: (el) => {
        sidebarNavEl.value = el;
    },
};

provide(PAPER_TOC_KEY, tocModel);

// `★MF-10`: the ramp is exactly saturated at this paper's 13 roots.
assertSectionRampFits(paperSections.length);

const { queueSidebarFollow } = useSidebarFollow({
    sidebarEl: sidebarNavEl,
    activeId,
    activeRootId,
    scrollSource: scrollContainer,
});

// `L/D11` — the index round-trip was provably an identity (`entry.node.id`
// found in the very array the entry's node came from); the entry carries the
// node itself.
const currentSection = computed(() =>
    activeRootId.value
        ? (sidebarState.treeIndex.get(activeRootId.value)?.node ?? null)
        : null,
);

onMounted(() => {
    nextTick(() => {
        updateScrollViewportHeight();
        updateSectionStartOffset();
        recalculate();
        queueSidebarFollow(true);
        armProgress();

        // Open on the line last read, or on the section a link names.
        if (opening && isSection(opening.id)) restorePlace(opening.id, opening.into);
    });
    window.addEventListener("pagehide", notePlace);
    window.addEventListener("resize", handleWindowResize);
    window.addEventListener("keydown", handleGlobalKeydown);
});

watch([scrollContainer, sectionWindowRoot], ([scroller, root]) => {
    bindScrollContainerObserver(scroller);
    if (!scroller || !root) {
        updateScrollViewportHeight();
        updateSectionStartOffset();
        return;
    }
    updateScrollViewportHeight();
    updateSectionStartOffset();
    nextTick(() => {
        recalculate();
        queueSidebarFollow(true);
    });
});

onBeforeUnmount(notePlace);
onUnmounted(() => {
    window.removeEventListener("pagehide", notePlace);
    scrollContainerResizeObserver?.disconnect();
    disarmProgress();
    stagedMounts.dispose();
    window.removeEventListener("resize", handleWindowResize);
    window.removeEventListener("keydown", handleGlobalKeydown);
});
</script>

<template>
    <div class="paper-root" :style="paperRootStyle">
        <div ref="scrollContainer" class="paper-scroll" :data-scrolled="scrolled || undefined">
            <!-- Mobile floating TOC bar -->
            <!-- UIA-F-162: content first. The floating bar is the phone's one
                 ToC from the top of the paper (the inline chapter list it used
                 to wait behind pushed the text off the first screen). -->
            <Transition name="slide-down">
                <PaperTocBar
                    v-if="!isDesktop"
                    :current-section="currentSection"
                    :current-page="currentPage"
                    :render-title="renderTitle"
                    :search="search"
                />
            </Transition>

            <!-- `PSM-3`: ONE modal, owned by the ancestor both ToC hosts share.
                 It used to be rendered inside `PaperSearch`, which mounts twice
                 below 1024px — two overlays, two inputs racing focus, and one
                 shared `isExpanded` driving both. -->
            <PaperSearchModal :search="search" />

            <div class="paper-layout mx-auto max-w-6xl px-[var(--page-gutter)] pt-2 pb-0 sm:pt-2 sm:pb-0">
                <div class="paper-columns">
                    <!-- Desktop sidebar TOC. X.F.W14.u — UIA-F-22: ONE PaperSearch
                         per breakpoint. The sidebar was only CSS-hidden below lg,
                         so on mobile two PaperSearch instances shared one state:
                         two listboxes with the same 30 option ids
                         (`aria-activedescendant` resolved to the hidden list), and
                         the hidden instance's capture-phase outside-pointerdown
                         closed the search before a tapped result could navigate.
                         Each host now mounts only at its own breakpoint. -->
                    <PaperTocDrawer v-if="isDesktop" :current-page="currentPage" :render-title="renderTitle" :search="search" />

                    <!-- Main article -->
                    <!-- UIA-F-61: the reading surface is glass Card (opaque: the ToC
                         drawer slides UNDER it, X.F.W14U.t), not a hand-rolled
                         cartoon card casting against the rail's shadow. -->
                    <Card as="article" surface="opaque" class="paper-article leading-relaxed">
                        <header class="paper-title-block mb-10 text-center">
                            <h1
                                class="font-serif-math text-display-2 font-bold tracking-tight leading-display"
                            >
                                An Introduction to<br /><span class="fourier-f">ℱ</span>ourier Analysis
                            </h1>
                        </header>


                        <PaperArticleWindow
                            :visible-items="visibleItems"
                            :top-spacer-px="topSpacerPx"
                            :bottom-spacer-px="bottomSpacerPx"
                            :register-root="registerWindowRoot"
                            :measure-section="measureSection"
                        />
                    </Card>
                </div>
            </div>
        </div>

        <!-- Bottom overlay: the back button. X-DS pass 1 · F1-09: the page
             readout left this overlay for the ToC hosts (`PaperPageReadout`). -->
        <div class="paper-bottom-overlay">
            <Transition name="fade-scale">
                <!-- `D/M-6`: name-from-content outranks `title`, so once the
                     badge rendered the sole history control announced itself as
                     a NUMBER — "2" — and below two as "Back (1 in history)".
                     The name is fixed and the count is decoration. -->
                <Button
                    v-if="navStack.length > 0"
                    emphasis="primary"
                    size="md" icon-only
                    type="button"
                    class="overlay-btn overlay-back"
                    aria-label="Back"
                    @click="navigateBack"
                >
                    <Undo2 class="h-3.5 w-3.5" />
                    <span v-if="navStack.length > 1" class="overlay-badge" aria-hidden="true">{{ navStack.length }}</span>
                </Button>
            </Transition>
        </div>
    </div>
</template>

<style scoped>
@reference "tailwindcss";
.paper-root {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

/* X-DS fourier pass 7 · DS-F7-C3: the top and bottom edge fades are deleted.
   They hung on the full-bleed root, so at the foot they ruled a pale band
   across the page grid either side of the article and half-washed its last
   line. The article is an opaque card on the page and needs no fade (ORIGIN
   had none). */

.paper-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior-y: contain;
    max-width: 100dvw;
}

/* X-DS fourier pass 7 (critic P7) · DS-F7C-C1: the scrolled rule is drawn at
   the cut and at the article's measure, not on the port's top edge (DS-F6P-C2
   drew it there: full-bleed across the page grid either side of the article at
   1440, and at 390 over the sticky ToC band, above the real cut).
   - Below lg the cut is the ToC band's foot, so the band ends on the rule once
     the port has scrolled (`--floating-toc-rule`, read by `PaperTocBar`'s
     `.floating-toc`; /morph's band recipe, DS-F5-C4).
   - At lg the rule is a 1px sticky line in the article's own grid track (the
     `::before` of `.paper-columns`, sharing the article's cell), so it runs the
     article's width and nothing else. Transparent at rest.
   No fade and no shadow (DS-F7-C3 stands). */
/* Canon F14 (restraint, C-8): at the top of the paper the page count says
   nothing the title does not; it appears once the reader has moved. Hidden,
   not removed, so nothing beside it shifts when it comes in. */
.paper-scroll:not([data-scrolled]) :deep(.page-readout) {
    visibility: hidden;
    opacity: 0;
}
/* O16 [59] (motion law): the readout fades in and out with the reading
   position; `visibility` holds through the fade-out (a discrete transition). */
.paper-scroll :deep(.page-readout) {
    transition:
        opacity var(--duration-normal) var(--ease-standard),
        visibility var(--duration-normal);
}
.paper-scroll[data-scrolled] .floating-toc {
    --floating-toc-rule: var(--border);
}

.paper-article {
    font-feature-settings: "liga", "kern";
    text-rendering: optimizeLegibility;
    -webkit-font-smoothing: antialiased;
    hyphens: auto;
    min-width: 0;
    /* UIA-F-61: radius, border, fill and cast are glass Card's (`--radius-card`,
       the opaque plate, the one light source). The padding is the page's. */
    padding: 1.25rem 1rem;
    overflow-x: hidden;
    box-sizing: border-box;
}

@media (min-width: 640px) {
    .paper-article {
        padding: 2rem 2.5rem;
    }
}

/* FORTY-FIRST A: on a phone the reading card takes glass's room radius, the
   one the stage routes' cards take (`styles/workspace.css`). */
@media (width < 40rem) {
    .paper-article {
        --radius-card: var(--radius-3xl);
    }
}

/* X §0hm D-22 — short landscape (844×390): the dock, the ToC band and the
   card top spent the whole first screen, so the first line of the paper stood
   under the fold. There the title takes display-1 (its fluid floor is the
   heading rung; display-2 set two 43 px lines), the title's foot and the card's
   top inset drop to the family step. */
@media (orientation: landscape) and (max-height: 500px) {
    .paper-article {
        padding-block-start: var(--space-family);
    }
    .paper-title-block {
        margin-block-end: var(--space-family);
    }
    .paper-title-block > h1 {
        font-size: var(--type-display-1);
    }
}

/* A.W2.c — folded from `styles/ios-fixes.css` (deleted): iOS-Safari + small-
   viewport code-block overflow. Co-located with `.paper-article` so the
   element and its mobile fix share an owner. */
@media (max-width: 640px) {
    .paper-article :deep(pre),
    .paper-article :deep(code) {
        font-size: 0.75rem;
        line-height: 1.4;
    }
    .paper-article :deep(pre) {
        max-width: calc(100dvw - 2rem);
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
    }
}

/* X-DS fourier pass 9 (critic F9C) · DS-F9C-T1: the one line both columns
   start on once the port has scrolled: the article's cut (`::before`) and the
   ToC rail's sticky top (`PaperTocDrawer`'s `--sidebar-top-inset`) read it, so
   the two tops never part under the dock (they stood ~7px apart). */
.paper-columns {
    --paper-cut-top: 0px;
    display: grid;
    grid-template-columns: 1fr;
    gap: 2rem;
    min-width: 0;
}

/* X.F.W14U.t — OA-60: the ToC track is `auto`, sized by the one ToC's own
   drawer width (`PaperTocDrawer.vue`, which carries the gutter as its tab rail), so
   hiding the ToC collapses the column and the paper slides over it. `center`
   keeps the paper centred in the room the collapsed column gives back; `start`
   would leave it flush left, and the default would stretch the auto track. */
@media (min-width: 1024px) {
    .paper-columns {
        grid-template-columns: auto minmax(0, 48rem);
        column-gap: 0;
        justify-content: center;
    }

    .paper-columns::before,
    .paper-article {
        grid-column: 2;
        grid-row: 1;
    }

    /* DS-F7C-C1: the scrolled rule, in the article's track. */
    .paper-columns::before {
        content: "";
        position: sticky;
        top: var(--paper-cut-top);
        z-index: 1;
        align-self: start;
        block-size: 1px;
        pointer-events: none;
    }

    .paper-scroll[data-scrolled] .paper-columns::before {
        background: var(--border);
    }
}

/* ── Bottom overlay ────────────────────────────────────────── */
.paper-bottom-overlay {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: var(--z-controls);
    pointer-events: none;
    display: flex;
    justify-content: flex-end;
    align-items: flex-end;
    padding: 0.75rem 1rem;
    padding-bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
}

/* X.F.W13.a — OA-14 (owner frame 2: "this is not a circle"). The history
   control measured 32×40 with `border-radius: 9999px` on the served page — a
   stadium, not a circle. Cause at the bytes: this block pinned `width/height:
   2rem` UNLAYERED while the glass Button's layered `min-block-size:
   var(--button-size)` (40px at `md`) still won the block axis, so only the
   inline axis shrank. It also restated the producer's border, fill, blur,
   shadow, hover lift and press scale per instance (and then had to re-add a
   focus outline its own shadow had erased, `★MF-1`). All of it retires: the
   glass `Button icon-only` is a `--button-size` square with half-size
   corners — a true circle — and owns its ink, press and focus ring. What
   remains is layout only: the overlay row is `pointer-events: none`, and the
   count badge is positioned against the button. */
.overlay-btn {
    pointer-events: auto;
    position: relative;
}

.overlay-badge {
    position: absolute;
    top: -4px;
    right: -4px;
    min-width: 16px;
    height: 16px;
    border-radius: var(--radius-badge);
    background: var(--primary);
    color: var(--primary-foreground);
    font-size: var(--type-micro);
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 3px;
    line-height: 1;
}

/* ── Transition: slide-down ──────────────────────────────── */
/* A.W3.d — bezier→`--ease-out-expo`. */
.slide-down-enter-active,
.slide-down-leave-active {
    transition: transform 0.25s var(--ease-out-expo),
                opacity 0.25s var(--ease-out-expo);
}

/* `D/M-5`: `translateY(-100%)` resolved against `.floating-toc`'s own
   `height: 0` root — zero distance, so only the co-declared opacity ever
   showed. A real length is the whole cure. */
.slide-down-enter-from,
.slide-down-leave-to {
    transform: translateY(-2.75rem);
    opacity: 0;
}

/* ── Transition: fade-scale (back button) ─────────────────── */
/* A.W3.d — bezier→`--ease-out-expo`. */
.fade-scale-enter-active,
.fade-scale-leave-active {
    transition: opacity 0.2s var(--ease-standard), transform 0.2s var(--ease-out-expo);
}

.fade-scale-enter-from {
    opacity: 0;
    transform: scale(0.8);
}

.fade-scale-leave-to {
    opacity: 0;
    transform: scale(0.8);
}
</style>
