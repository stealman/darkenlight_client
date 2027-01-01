<template>
    <section class="clothing" aria-labelledby="clothing-title">
        <h3 id="clothing-title">{{ t('character.clothing.title') }}</h3>
        <div v-for="part in parts" :key="part" class="clothing-row" role="group" :aria-label="t('character.clothing.' + part)">
            <span>{{ t('character.clothing.' + part) }}</span>
            <div class="swatches">
                <button v-for="(hex, index) in clothingPalette" :key="hex" type="button" class="swatch"
                    :style="{'--dye': hex}" :aria-pressed="colors[part] === hex"
                    :title="t('character.clothing.colors.' + index)" :aria-label="t('character.clothing.colors.' + index)"
                    @click="apply({...colors, [part]: hex})">
                    <i v-if="colors[part] === hex" class="pi pi-check" aria-hidden="true" />
                </button>
            </div>
            <label class="swatch picker" :style="{'--dye': colors[part]}" :title="t('character.clothing.custom')">
                <i class="pi pi-palette" aria-hidden="true" />
                <input type="color" :value="colors[part]" :aria-label="t('character.clothing.custom')"
                    @change="apply({...colors, [part]: ($event.target as HTMLInputElement).value})" />
            </label>
        </div>
        <div class="clothing-note">
            <small>{{ t('character.clothing.hint') }}</small>
            <button type="button" class="dialog-button" @click="apply(defaultClothing)">{{ t('character.clothing.reset') }}</button>
        </div>
    </section>
</template>

<script setup lang="ts">
import {computed} from 'vue'
import {clothingPalette, defaultClothing} from '@/babylon/character/characterMaterial'
import {MyPlayer} from '@/data/myPlayer'
import {useI18n} from '@/i18n'
import {Connector} from '@/network/connector'
import {ClothingColorsMsg} from '@/network/messages'
import type {ClothingColors} from '@game/character/characterAppearance'

const {t} = useI18n()
const parts = ['shirt', 'trousers'] as const
const colors = computed(() => MyPlayer.myCharRef.value?.clothing ?? defaultClothing)

function apply(next: ClothingColors) {
    const character = MyPlayer.myCharRef.value
    if (!character || (next.shirt === colors.value.shirt && next.trousers === colors.value.trousers)) return
    character.clothing = next
    // Keep the original Babylon mesh identity when updating per-mesh uniforms.
    MyPlayer.myChar?.model?.outfit?.setClothing(next)
    Connector.sendMessage(new ClothingColorsMsg(next))
}
</script>

<style scoped>
.clothing {
    width: min(100%, 38rem);
    display: grid;
    gap: var(--space-md);
    container-type: inline-size;
}
h3 {
    margin: 0;
    text-align: center;
    font: 600 1.2rem var(--font-title);
    color: var(--gold);
}
.clothing-row {
    display: grid;
    align-items: center;
    grid-template-columns: 5rem 1fr 2rem;
    gap: var(--space-md);
}
.swatches {
    display: grid;
    grid-template-columns: repeat(10, 1fr);
    gap: var(--space-xs);
}
.swatch {
    display: grid;
    place-items: center;
    height: 2rem;
    padding: 0;
    cursor: pointer;
    background: linear-gradient(150deg, transparent, var(--shadow-soft)), var(--dye);
    border: 1px solid var(--hud-mid);
    border-radius: var(--radius);
    box-shadow: var(--shadow-inset);
    color: var(--gold-bright);
    text-shadow: var(--text-shadow);
}
.swatch:hover, .swatch:focus-within, .swatch[aria-pressed="true"] {
    outline: 2px solid var(--gold);
    outline-offset: 1px;
}
.picker { position: relative; }
.picker input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    cursor: pointer;
    opacity: 0;
}
.clothing-note {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-sm);
    color: var(--paper-dim);
}
@container (max-width: 32rem) {
    .swatches { grid-template-columns: repeat(5, 1fr); }
    .clothing-row { gap: var(--space-sm); grid-template-columns: 4.5rem 1fr 2rem; }
}
</style>
