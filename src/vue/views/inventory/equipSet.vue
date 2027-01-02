<template>
    <div class="equipment-panel">
        <div class="equipment-layout">
            <div
                v-for="slot in equipSlots"
                :key="slot.key"
                :data-equip-slot="slot.key"
                :data-click-sound="slot.image ? '' : undefined"
                :data-rarity="slot.rarity"
                :data-weapon="slot.weapon"
                :class="['equip-slot', slot.className, slot.durabilityStatus ? `item-durability--${slot.durabilityStatus}` : null, { 'equip-slot--tooltip-active': activeSlotKey === slot.key }]"
                @pointerdown="emit('slot-pointerdown', slot.key, $event)"
            >
                <EquipmentSlotIcon v-if="!slot.image" :slot="slot.key" />
                <template v-else>
                    <img :src="slot.image" :alt="`${slot.key} item`" class="equip-item-image" />
                    <ItemSlotPips :count="slot.openEnchantSlots" :custom="slot.customEnchantments" />
                    <span
                        v-if="slot.durabilityStatus"
                        class="item-durability-indicator"
                        :style="{ width: `${slot.durabilityPercent}%` }"
                    ></span>
                    <span v-for="marker in slot.markers" :key="marker" class="weapon-setup-marker">{{ weaponSetLabels[marker] }}</span>
                </template>
            </div>

            <template v-if="showWeaponSetups">
                <button v-for="(label, setup) in weaponSetLabels" :key="setup" type="button"
                    class="equip-slot equip-slot-weapon-setup" :class="['slot-weapon-setup-' + setup, {pressed: weaponSetupPressed[setup]}]"
                    :aria-label="t('interface.set') + ' ' + label"
                    data-click-sound="manual"
                    @pointerenter="$event.pointerType === 'mouse' && emit('weapon-setup-hover', setup, $event)"
                    @pointerdown.prevent="emit('weapon-setup-pointerdown', setup, $event)"
                    @pointerup.prevent="emit('weapon-setup-pointerup', setup, $event)"
                    @pointercancel.prevent="emit('weapon-setup-pointercancel', setup)"
                    @pointerleave.prevent="emit('weapon-setup-pointercancel', setup)"
                    @click="keyboardActivate(setup, $event)">
                    <span>{{ label }}</span>
                </button>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import {t} from '@/i18n'
import {weaponSetLabels, type EquipSlotView, type WeaponSetupType} from './equipmentSlots'
import EquipmentSlotIcon from './EquipmentSlotIcon.vue'
import ItemSlotPips from './ItemSlotPips.vue'

withDefaults(defineProps<{
    equipSlots: EquipSlotView[]
    weaponSetupPressed?: Record<WeaponSetupType, boolean>
    showWeaponSetups?: boolean
    activeSlotKey?: string | null
}>(), {
    weaponSetupPressed: () => ({primary: false, secondary: false}),
    showWeaponSetups: true,
    activeSlotKey: null,
})

const emit = defineEmits([
    'slot-pointerdown',
    'weapon-setup-hover',
    'weapon-setup-pointerdown',
    'weapon-setup-pointerup',
    'weapon-setup-pointercancel',
])
function keyboardActivate(setup: WeaponSetupType, event: MouseEvent) {
    if (event.detail === 0) emit('weapon-setup-pointerup', setup, event)
}
</script>
