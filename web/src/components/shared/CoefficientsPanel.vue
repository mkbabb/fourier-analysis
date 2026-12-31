<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from "vue";
import { ConfiguratorLayer } from "@mkbabb/glass-ui/configurator";
import CoefficientsSpectrum from "@/components/shared/CoefficientsSpectrum.vue";
import type { BasisComponent } from "@/lib/types";

/**
 * X.F.W14V.au3 — A2-FO-L1-6: the one Coefficients layer, on /visualize's
 * sidebar and /equation's aside.
 *
 * Canon F7 (restraint, C-8): the layer carries no caption. Its count
 * ("21 harmonics · n = ±20") restated the list below it and a third count of
 * the series, and the note that reconciled it with the formula went when the
 * formula and the list began to follow one count (canon F3).
 */
defineProps<{
    components: BasisComponent[];
    emptyText?: string;
    /** A real series: c₋ₙ mirrors cₙ, so the list is one row per ±n pair. */
    paired?: boolean;
}>();

const open = ref(false);
const expanded = ref(false);
/*
 * The list is mounted while the layer is open, and until it has finished
 * closing. Mounted behind the closed layer it was rendered, and every row
 * measured for its move, on each step of a Harmonics drag no one could see it
 * answer.
 */
const mounted = ref(false);
const layer = useTemplateRef<InstanceType<typeof ConfiguratorLayer>>("layer");
watch(open, async (is) => {
    if (is) {
        mounted.value = true;
        return;
    }
    await nextTick();
    const region = (layer.value?.$el as HTMLElement | undefined)?.querySelector('[role="region"]');
    // The layer's own close; a reopen cancels it, and the list stays.
    await Promise.allSettled((region?.getAnimations({ subtree: true }) ?? []).map((a) => a.finished));
    if (!open.value) mounted.value = false;
});
</script>

<template>
    <ConfiguratorLayer ref="layer" v-model:open="open" label="Coefficients">
        <CoefficientsSpectrum v-if="mounted" v-model:expanded="expanded" :components="components" :empty-text="emptyText" :paired="paired" />
    </ConfiguratorLayer>
</template>
