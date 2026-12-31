<script setup lang="ts">
import { computed } from "vue";
import { ScrollProgressRim } from "@mkbabb/glass-ui/scroll-progress-rim";
import { useDockProgress } from "@/composables/useDockProgress";
import { usePageScroll } from "@/composables/usePageScroll";

/**
 * The dock's progress line, as its own component: the page's own measure (a
 * job on the stage), else its reading progress. The value moves on every
 * frame of a scroll and is read here alone, so a scroll renders this line and
 * not the dock around it (its menus, tooltips and icons).
 */
const dockProgress = useDockProgress();
const { progress, progressStops } = usePageScroll();
const value = computed(() => dockProgress.value ?? progress.value ?? 0);
</script>

<template>
    <ScrollProgressRim edge="border" :value="value" :stops="progressStops" />
</template>
