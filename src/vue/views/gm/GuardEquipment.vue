<template>
    <label :class="fieldClass">
        <span>Guard type</span>
        <select v-model="kind" aria-label="Guard type">
            <option value="fighter">Fighter (plate)</option>
            <option value="archer">Archer (chain)</option>
        </select>
    </label>
    <label :class="fieldClass">
        <span>Armor material</span>
        <select v-model.number="material" aria-label="Armor material">
            <option v-for="metal in PlateArmorMaterials" :key="metal.id" :value="metal.id">
                {{ metal.name.replace('-', ' ').replace(/\b\w/g, c => c.toUpperCase()) }}
            </option>
        </select>
    </label>
    <label :class="fieldClass">
        <span>Weapon</span>
        <select v-model="weapon" aria-label="Guard weapon">
            <option v-if="kind === 'fighter' && !weapon" :value="undefined">None</option>
            <option v-for="item in weapons" :key="item.id" :value="{modelId: item.modelId, materialId: item.materialId}">
                {{ t(`items.weapons.${item.name}`) }}
            </option>
        </select>
    </label>
</template>

<script setup>
import {computed} from 'vue'
import {useI18n} from '@/i18n'
import {PlateArmorMaterials} from '@game/character/items/codebook/armorsCodebook'
import {WeaponCategories, WeaponsCodebookData} from '@game/character/items/codebook/weaponsCodebook'
import {defaultGuardWeapon} from '@game/npc/guardUniform'

const {t} = useI18n()
const props = defineProps({modelValue: Object, fieldClass: String})
const emit = defineEmits(['update:modelValue'])
const update = fields => emit('update:modelValue', {...props.modelValue, ...fields})
const kind = computed({
    get: () => props.modelValue.kind,
    set: kind => update({kind, weapon: defaultGuardWeapon(kind)}),
})
const material = computed({
    get: () => props.modelValue.materialId,
    set: materialId => update({materialId}),
})
const weapon = computed({
    get: () => props.modelValue.weapon,
    set: weapon => update({weapon}),
})
const weapons = computed(() => WeaponsCodebookData.filter(item =>
    (item.category === WeaponCategories.BOW) === (kind.value === 'archer')))
</script>
