<script setup lang="ts">
/**
 * The ⌘K search palette.
 *
 * X.F.W14U.paper — UIA-F-64 (⊕ F-160, F-235 on this surface): every control is
 * a glass primitive. The palette was hand-built from a Dialog, a raw `<input>`
 * with a local focus ring, `Button role="option"` rows (thirty tab stops) and
 * an inline-style plate geometry; it is now glass `Command`: `CommandInput`
 * (the combobox), `CommandList` (the listbox, the producer's scroll fade),
 * one `CommandGroup` per result type, `CommandItem` rows on the producer's
 * row register with one highlighted descendant, and `CommandEmpty`.
 *
 * It is glass's `CommandDialog`. The paper ranks its own results
 * (`usePaperSearch`, word-start matching, UIA-F-161), so the palette passes
 * `ignore-filter` and glass keeps the rows as written.
 *
 * The query is the paper's (`usePaperSearch`), so reka's own search-term
 * resets are off: `reset-search-term-on-select` runs once at mount (an
 * immediate watcher) and emptied the query the palette was opened with (⌘K
 * from the field, UIA-F-159); `reset-search-term-on-blur` would empty it on
 * the Esc collapse that UIA-F-25 keeps it through.
 *
 * Kept: UIA-F-25 (one dismissal owner — `deliberate`, Esc collapses and keeps
 * the query), UIA-F-63 (an empty query is not a miss), UIA-F-65 (Clear empties
 * and keeps focus), `C-7` (the field's name is its `aria-label`).
 */
import { computed, nextTick, ref } from "vue";
import { Button } from "@mkbabb/glass-ui/button";
import { DialogDescription, DialogTitle } from "@mkbabb/glass-ui/dialog";
import {
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@mkbabb/glass-ui/command";
import type { PaperSearchState } from "./usePaperSearch";
import PaperSearchResultRow from "./PaperSearchResultRow.vue";
import { TYPE_GROUPS, groupByType } from "./searchHelpers";

const props = defineProps<{
    search: PaperSearchState;
}>();

const groups = computed(() => groupByType(props.search.results.value));

const inputRef = ref<InstanceType<typeof CommandInput> | null>(null);

function focusInput() {
    (inputRef.value?.$el as HTMLElement | undefined)?.querySelector("input")?.focus();
}

function clearQuery() {
    props.search.clear();
    nextTick(focusInput);
}

function setOpen(open: boolean) {
    props.search.isExpanded.value = open;
}
</script>

<template>
    <!-- A pick keeps its rows through the palette's leave; the query is cleared
         and the result navigated to when it has left (glass's `leave-finished`). -->
    <CommandDialog
        class="search-palette"
        ignore-filter
        :reset-search-term-on-blur="false"
        :reset-search-term-on-select="false"
        :open="search.isExpanded.value"
        @update:open="setOpen"
        @leave-finished="search.afterLeave()"
    >
        <DialogTitle class="sr-only">Search the paper</DialogTitle>
        <DialogDescription class="sr-only">
            Type to search sections, theorems, equations and figures. Use the up and
            down arrows to move through the results and Enter to go to one.
        </DialogDescription>
        <div class="search-palette-field">
            <CommandInput
                ref="inputRef"
                auto-focus
                placeholder="Search paper..."
                aria-label="Search the paper"
                spellcheck="false"
                :model-value="search.query.value"
                @update:model-value="(q: string) => (search.query.value = q)"
            />
            <!-- UIA-F-25 / F-65: Clear shows only with a query, and it
                 clears; dismissal is the dialog's (Esc, outside). -->
            <Button
                v-if="search.query.value"
                emphasis="quiet"
                size="sm"
                type="button"
                class="search-palette-clear"
                @click="clearQuery"
            >
                Clear
            </Button>
        </div>
        <CommandList>
            <CommandEmpty>
                {{
                    search.debouncedQuery.value
                        ? "No results"
                        : "Search theorems, equations, figures and sections"
                }}
            </CommandEmpty>
            <CommandGroup
                v-for="group in groups"
                :key="group.type"
                :heading="TYPE_GROUPS[group.type] ?? group.type"
            >
                <CommandItem
                    v-for="r in group.items"
                    :key="r.key"
                    :value="r.key"
                    @select="search.selectResult(r)"
                >
                    <PaperSearchResultRow :result="r" :query="search.debouncedQuery.value" />
                </CommandItem>
            </CommandGroup>
        </CommandList>
        <!-- UIA-F-235: the keyboard legend is for a keyboard; a touch
             reader never sees it (`(hover: hover)` below). -->
        <div class="search-palette-legend" aria-hidden="true">
            <span class="search-palette-hint fira-code">
                <kbd class="kbd">&uarr;</kbd><kbd class="kbd">&darr;</kbd> navigate
            </span>
            <span class="search-palette-hint fira-code">
                <kbd class="kbd">&crarr;</kbd> select
            </span>
            <span class="search-palette-hint fira-code">
                <kbd class="kbd">esc</kbd> collapse
            </span>
        </div>
    </CommandDialog>
</template>

<style scoped>
/* What is left here is layout only: the Clear in the search row's end, and the
   legend row. Plate, scrim, search row, list, groups, empty state and scroll
   fade are glass's. */
.search-palette-field {
    position: relative;
    flex: none;
}

/* The query ends before the Clear. */
.search-palette-field :deep(.command__input) {
    padding-inline-end: 4.5rem;
}

.search-palette-clear {
    position: absolute;
    inset-block: 0;
    inset-inline-end: var(--overlay-pad);
    margin-block: auto;
}

.search-palette-legend {
    display: none;
    align-items: center;
    gap: 1rem;
    flex: none;
    padding: 0.25rem calc(var(--overlay-pad) + 0.75rem) var(--overlay-pad);
}

/* UIA-F-235: a keyboard legend on a keyboard-and-pointer device only. */
@media (hover: hover) and (pointer: fine) {
    .search-palette-legend {
        display: flex;
    }
}

.search-palette-hint {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: var(--type-caption);
    /* `PSM-4`: the strong rung on the producer's translucent plate. */
    color: var(--muted-foreground-strong);
}
</style>
