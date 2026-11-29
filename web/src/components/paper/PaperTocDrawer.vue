<script setup lang="ts">
/**
 * X.F.W14V.au5 — A2-FO-L1-1: the DESKTOP host of the one ToC tree
 * (`PaperTocTree`), split out of the 909-line `PaperToc.vue` (two hosts, two
 * hand-rolled trees, both search variants). This file is the drawer and
 * nothing else; the rows are the tree's.
 *
 * X.F.W14U.t — per the owner (2026-09-24), the ToC is a drawer: "it should
 * slide under the paper and become a drawer that expands out to where it is
 * now." The toggle collapses the paper grid's ToC column; the paper slides
 * over the ToC, which is clipped at the column's inline end and goes under
 * it, and a drawer tab stays at the paper's edge. Expanding returns the column
 * to its width, so the ToC is exactly where it was (its own scroll kept — it
 * never unmounts). The state persists per viewer (`useSafeStorage`).
 *
 * P-2 (COHESION §0cr): glass has no edge-drawer-under-content primitive, so
 * the drawer is fourier's layout, and ALL of its motion lives in this file's
 * one `.paper-sidebar` rule block, so one glass primitive can replace it at
 * the landing repin (P-2-ADOPT). The visible surfaces are glass's (`Button`,
 * `Collapsible`, `Tooltip`); none is copied or restyled.
 */
// X.F.W3 repair 1 / `FR-TT-20` — THE ONE IMPORT IDENTITY: the tooltip barrel.
import { Tooltip } from "@/components/ui/tooltip";
import PaperSearch from "./PaperSearch.vue";
import PaperPageReadout from "./PaperPageReadout.vue";
import PaperTocTree from "./PaperTocTree.vue";
import type { PaperSearchState } from "./search/usePaperSearch";
import { injectPaperToc } from "./paperToc";
import { safeGetItem, safeSetItem } from "@/composables/useSafeStorage";
import { Button } from "@mkbabb/glass-ui/button";
import { GlassDock, DockControl } from "@mkbabb/glass-ui/dock";
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from "@mkbabb/glass-ui/collapsible";
import { ArrowUpToLine, ChevronDown, ChevronUp, PanelLeftClose, PanelLeftOpen } from "@lucide/vue";
import { nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from "vue";

defineProps<{
    renderTitle: (title: string) => string;
    search: PaperSearchState;
    /** The page being read (X-DS pass 1 · F1-09: the readout's desktop home). */
    currentPage: number;
}>();

// The ONE ToC model, injected (COHESION §0o ESC-2 / §3 D9).
const toc = injectPaperToc();
const { sections, scrollToTop } = toc;

/** A glass `Button` ref is the component instance; its root is `$el`. */
function elementOf(r: unknown): HTMLElement | null {
    if (!r) return null;
    return r instanceof HTMLElement ? r : ((r as { $el?: HTMLElement }).$el ?? null);
}

/** X.F.W13.a — the CONTENTS disclosure's state; the list opens on arrival. */
const contentsOpen = ref(true);

// Only the drawer's list is scroll-followed (`useSidebarFollow`); the phone
// bar never registers, so its mount/unmount cannot clear the drawer's.
const sidebarNav = ref<HTMLElement | null>(null);
watch(sidebarNav, (el) => toc.registerNavEl(el), { immediate: true });

/** X-DS DS-F14C-L1: the list has scrolled under the held head (the follow
 *  scrolls it too), so the head's foot shows the cut's hairline. */
const navScrolled = ref(false);
function onNavScroll() {
    navScrolled.value = (sidebarNav.value?.scrollTop ?? 0) > 0;
}
onBeforeUnmount(() => toc.registerNavEl(null));

/**
 * X.F.W14U.t — the drawer. Persisted per viewer (localStorage: the viewer's
 * choice, not the session's), read synchronously so a returning reader's
 * closed drawer paints closed with no slide on arrival.
 */
const DRAWER_KEY = "fourier:paper-toc-open";
const drawerId = `paper-toc-${useId()}`;
const drawerOpen = ref(safeGetItem(localStorage, DRAWER_KEY) !== "0");
const drawerTabRef = useTemplateRef<unknown>("drawerTab");

function toggleDrawer() {
    drawerOpen.value = !drawerOpen.value;
    safeSetItem(localStorage, DRAWER_KEY, drawerOpen.value ? "1" : "0");
    // Focus returns to the toggle: the ToC it controls goes inert when shut, so
    // focus is never left inside a hidden region.
    nextTick(() => elementOf(drawerTabRef.value)?.focus());
}
</script>

<template>
    <aside class="paper-sidebar" :data-state="drawerOpen ? 'open' : 'closed'">
        <div class="paper-toc-drawer">
            <!-- X-DS pass 7 · DS-F7X-C1: the rail is glass's OPAQUE surface
                 (`data-surface="opaque"`), on its `glass-quiet` rung; the
                 `.glass-opaque` class kept the rung's blur (DS-F7X-G1, O-87). -->
            <nav
                :id="drawerId"
                ref="sidebarNav"
                class="sidebar-nav glass-quiet scrollbar-thin"
                data-surface="opaque"
                :data-contents="contentsOpen ? 'open' : 'closed'"
                :data-scrolled="navScrolled || undefined"
                aria-label="Table of contents"
                :inert="!drawerOpen"
                @scroll.passive="onNavScroll"
            >
                <!-- X.F.W13.a — OA-13: the CONTENTS disclosure is the producer's
                     `Collapsible` (it owns `aria-expanded` and the motion) on a
                     glass `Button icon-only` whose own circle is not overwritten. -->
                <Collapsible v-model:open="contentsOpen">
                    <!-- X-DS fourier pass 6 (critic P6) · DS-F6P-C1: the search
                         and the CONTENTS header are the rail's head, held at
                         the top while only the list scrolls under it. -->
                    <div class="sidebar-head">
                        <PaperSearch :search="search" variant="sidebar" :column="sidebarNav" />
                        <div class="sidebar-header">
                            <!-- X-DS DS-F-C9: the page readout sits in the CONTENTS
                                 header row, inside the rail's plate. O16 [59]: it is
                                 the label's caption, in the label's own column, so
                                 it never adds a line under the row (the tools' dock
                                 is taller than both); at the top of the paper it
                                 fades out in place and leaves no chin. -->
                            <!-- Audit 27: no "Contents" heading over the contents
                                 (the rail is named "Table of contents"). -->
                            <div class="sidebar-title">
                                <PaperPageReadout v-if="drawerOpen" :current-page="currentPage" class="sidebar-page" />
                            </div>
                            <!-- X.F.W14.r — r1: the scroll-to-top sits BESIDE the
                                 disclosure on the same glass primitive. -->
                            <!-- O16 [58] (owner, 13 Nov: "this should be a glass-ui
                                 dock"): the three tools sit on one glass dock, each
                                 a DockControl (its hover plate, press and focus ring
                                 are glass's); two or three tools need no summary
                                 face, so the dock never collapses. -->
                            <GlassDock fit-content :collapse="false" class="sidebar-header-actions">
                                <Tooltip text="Scroll to top" side="right">
                                    <DockControl
                                        class="sidebar-scroll-top"
                                        aria-label="Scroll to top"
                                        @click="scrollToTop()"
                                    >
                                        <ArrowUpToLine />
                                    </DockControl>
                                </Tooltip>
                                <Tooltip :text="contentsOpen ? 'Collapse contents' : 'Expand contents'" side="right">
                                    <CollapsibleTrigger as-child>
                                        <DockControl
                                            class="sidebar-contents-toggle"
                                            aria-label="Contents"
                                        >
                                            <span class="chevron-pair" aria-hidden="true">
                                                <ChevronUp class="contents-chevron" />
                                                <ChevronDown class="contents-chevron chevron-pair-turned" />
                                            </span>
                                        </DockControl>
                                    </CollapsibleTrigger>
                                </Tooltip>
                                <!-- X-DS pass 1 · F1-06: while open, the drawer's
                                     own toggle is one of the CONTENTS header's
                                     controls, not a bare glyph in the gutter. -->
                                <Tooltip v-if="drawerOpen" text="Hide contents" side="right">
                                    <DockControl
                                        ref="drawerTab"
                                        class="paper-toc-tab"
                                        aria-label="Hide contents"
                                        aria-expanded="true"
                                        :aria-controls="drawerId"
                                        @click="toggleDrawer"
                                    >
                                        <PanelLeftClose />
                                    </DockControl>
                                </Tooltip>
                            </GlassDock>
                        </div>
                    </div>
                    <CollapsibleContent>
                        <!-- X.F.W14V.au5 — A2-FO-L1-1: the one tree. -->
                        <PaperTocTree :nodes="sections" :render-title="renderTitle" />
                    </CollapsibleContent>
                </Collapsible>
            </nav>
        </div>
        <!-- The rail is the gutter between the ToC and the paper. Shut, it
             holds the drawer's labelled edge tab, flush against the paper's
             inline-start edge. Focus follows the toggle between its two seats
             (`toggleDrawer`). X-DS pass 2 · DS-F2-C7: the rotated page readout
             that hung under the shut tab (a frameless glyph in the gutter) is
             gone; the readout lives in the open drawer's header. -->
        <div class="paper-toc-tab-rail">
            <template v-if="!drawerOpen">
                <Button
                    ref="drawerTab"
                    emphasis="quiet"
                    size="sm"
                    type="button"
                    class="paper-toc-tab paper-toc-tab--edge"
                    aria-label="Show contents"
                    aria-expanded="false"
                    :aria-controls="drawerId"
                    @click="toggleDrawer"
                >
                    <PanelLeftOpen class="sidebar-contents-icon" />
                    Contents
                </Button>
            </template>
        </div>
    </aside>
</template>

<style scoped>
@reference "tailwindcss";

/* ── the drawer ───────────────────────────────────────────────────────────────────
   X.F.W14U.t — THE DRAWER'S MOTION, IN ONE PLACE (P-2: the rule block a glass
   edge-drawer primitive replaces at the landing repin). The rail IS the paper
   grid's ToC column (`PaperView` sizes that track `auto`), so its width is the
   column's: open = the ToC + the tab rail, shut = the tab rail alone. The paper
   slides over as the column narrows; the ToC stays put and is clipped at the
   drawer's inline end — it goes under the paper — and turns `hidden` only once
   the slide has ended (out of the tab order and the a11y tree; `inert` already
   holds it from the first frame). Expanding reverses the same width, so the
   ToC returns exactly to its place. */
.paper-sidebar {
    /* DS-F9C-T1: the rail pins on the article's cut line (`PaperView`). */
    --sidebar-top-inset: var(--paper-cut-top, 0px);
    --sidebar-bottom-inset: 1.5rem;
    --paper-toc-width: 17rem;
    /* The tab rail is the gutter between the ToC and the paper. */
    --paper-toc-tab: var(--control-h-sm);
    --paper-toc-motion: var(--duration-slow) var(--ease-out-expo);
    display: none;
}

/* X-DS pass 4 · DS-F4-C3: where the page has the room, the rail is wide
   enough that most chapter titles hold one line (9 of 14 wrapped at 17rem
   while the paper plate left ~180 px of empty grid each side at 1440). */
@media (min-width: 1280px) {
    .paper-sidebar {
        --paper-toc-width: 19.5rem;
    }
}

@media (min-width: 1024px) {
    .paper-sidebar {
        display: flex;
        position: sticky;
        top: var(--sidebar-top-inset);
        align-self: start;
        min-height: 0;
        width: calc(var(--paper-toc-width) + var(--paper-toc-tab));
        transition: width var(--paper-toc-motion);
    }

    .paper-sidebar[data-state="closed"] {
        width: var(--paper-toc-tab);
    }

    .paper-toc-drawer {
        flex: 1 1 0;
        min-width: 0;
        /* `clip`, not `hidden`: no scroll container, so nothing inside becomes
           scrollable sideways; the margin keeps the nav's own offset shadow. */
        overflow: clip;
        overflow-clip-margin: 4px;
    }

    .paper-sidebar[data-state="closed"] .sidebar-nav {
        visibility: hidden;
        transition: visibility 0s linear var(--duration-slow);
    }

    .paper-toc-tab-rail {
        flex: none;
        width: var(--paper-toc-tab);
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 0.5rem;
        padding-top: 0.625rem;
    }

    /* X-DS pass 1 · F1-06 — the shut drawer's edge tab: the glass Button set
       vertically (its inline axis runs down the rail), labelled, and flush
       against the paper card. Layout only; the Button's face is glass's.
       X-DS pass 2 · DS-F2-C7: a hairline on its paper side, with that side's
       corners squared, so the tab reads as attached to the paper. */
    .paper-toc-tab--edge {
        writing-mode: vertical-rl;
        border-right: 1px solid var(--border);
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
    }
}

/* O16 [59]: the label and its page caption stack in one column beside the
   tools' dock (the 17rem row has no room for them side by side). */
.sidebar-title {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 1.25;
}

/* Reduced motion: the rail still opens and closes on a tween, a short one,
   and its list leaves when that tween ends (never a cut). */
@media (prefers-reduced-motion: reduce) {
    .paper-sidebar {
        transition-duration: var(--duration-fast);
    }
    .paper-sidebar[data-state="closed"] .sidebar-nav {
        transition-delay: var(--duration-fast);
    }
}

.sidebar-nav {
    width: var(--paper-toc-width);
    max-height: calc(
        var(--paper-scroll-viewport-height, 100dvh) - var(--sidebar-top-inset) - var(--sidebar-bottom-inset)
    );
    overflow-y: auto;
    overscroll-behavior-y: contain;
    overscroll-behavior-x: contain;
    scrollbar-gutter: stable;
    scroll-padding-bottom: var(--sidebar-bottom-inset);
    touch-action: pan-y;
    /* DS-F6P-C1: the top inset is the head's own (`.sidebar-head`), so the
       held head sits flush at the port's top with nothing showing above it. */
    padding: 0 0.625rem var(--sidebar-bottom-inset);
    /* X.F.W14U.paper — UIA-F-61: the rail is `.glass-quiet` (DESIGN.md:47),
       not a hand-rolled cartoon card whose +3px cast fell against the
       article's −3px (two light sources). Border, fill and cast are the quiet
       tier's; the panel radius (F.W13 frame 1) reaches it through the tier's
       own contextual radius. */
    --radius-ctx: var(--radius-panel);
}

/* UIA-F-234: a collapsed CONTENTS reclaims its space — the card hugs its
   header instead of keeping the list's bottom inset as an empty band. */
.sidebar-nav[data-contents="closed"] {
    padding-bottom: 0.625rem;
}

.sidebar-nav[data-contents="closed"] .sidebar-header {
    margin-bottom: 0;
}

/* O16 [59] (motion law): the card's foot moves on the Collapsible's own clock
   and curve (glass's present spring), so it arrives with the list's end
   instead of jumping before it. */
.sidebar-nav,
.sidebar-header {
    transition-property: padding-bottom, margin-bottom;
    transition-duration: var(--spring-present-duration);
    transition-timing-function: var(--spring-present);
}
@media (prefers-reduced-motion: reduce) {
    .sidebar-nav,
    .sidebar-header {
        transition-duration: 0.01ms;
    }
}

/* X-DS fourier pass 6 (critic P6) · DS-F6P-C1: deep in the paper the follow
   scrolled the whole rail, so the search, the CONTENTS label, its tools and
   the page readout left view and the rail began mid-tree, untitled. The head
   is held at the port's top on the rail's own opaque fill (glass's
   `data-surface="opaque"` is `--card`); only the list scrolls under it. No
   shadow: the head is the same plate. `flow-root` keeps the header's bottom
   margin inside the fill.
   X-DS fourier pass 14 (critic F14C) · DS-F14C-L1: at rest no rule either,
   but once the list has scrolled under the head the cut shows the app's one
   hairline at the head's foot, as the article's own cut does (DS-F7C-C1). */
.sidebar-head {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flow-root;
    padding-top: 0.625rem;
    background: var(--card);
}

.sidebar-head::after {
    content: "";
    position: absolute;
    inset-inline: 0;
    inset-block-end: -1px;
    block-size: 1px;
    background: transparent;
    pointer-events: none;
}

.sidebar-nav[data-scrolled] .sidebar-head::after {
    background: var(--border);
}

.sidebar-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 0.625rem;
    margin-bottom: 0.5rem;
}

/* O16 [58]: the tools' dock sits at the row's end; glass owns its plate. */
.sidebar-header-actions {
    flex: none;
}

/* X.F.W13.a — OA-13: the glass `Button icon-only` owns its geometry and ink;
   the glyph is sized by a `size-*`-free class the producer's
   `svg:not([class*=size-])` guard leaves to us. */
.sidebar-contents-icon {
    width: 0.875rem;
    height: 0.875rem;
    transition: transform var(--duration-fast) var(--ease-standard);
}

/* The disclosure chevron turns with the Contents state. Keyed on
   `aria-expanded`, not `data-state`: the Tooltip's own trigger stamps
   `data-state` (its open/closed) on this same node and wins it. The glyphs sit
   in their pair, not on the control, so they take the dock's glyph size here
   (`.dock-icon-button > svg` reads only a child). */
.contents-chevron {
    width: var(--dock-icon-glyph, 1.25rem);
    height: var(--dock-icon-glyph, 1.25rem);
    transition: transform var(--duration-normal) var(--ease-standard);
}
@media (prefers-reduced-motion: no-preference) {
    .sidebar-contents-toggle[aria-expanded="false"] .contents-chevron {
        transform: rotate(180deg);
    }
}
/* Reduced motion: the chevron never turns; its two glyphs cross-fade (the
   dock's chevron rule). */
@media (prefers-reduced-motion: reduce) {
    .contents-chevron {
        transition: opacity var(--duration-fast) var(--ease-standard);
    }
    .sidebar-contents-toggle[aria-expanded="false"] .contents-chevron:not(.chevron-pair-turned),
    .sidebar-contents-toggle:not([aria-expanded="false"]) .chevron-pair-turned {
        opacity: 0;
    }
}

</style>
