<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ selectedNpc ? 'Edit ' + (selectedNpc.name || 'NPC') : 'Place an NPC' }}</strong>
            <small v-if="selectedNpc">#{{ selectedNpc.id }}</small>
        </header>

        <div v-if="selectedNpc" class="gm-editor__actions">
            <button class="dialog-button gm-editor__primary" @click="openNpcDetailsDialog">Detailed settings</button>
            <button class="dialog-button" @click="cancelSelectedNpc">Cancel</button>
        </div>

        <template v-else>
            <fieldset class="gm-editor__fields">
                <legend>NPC</legend>
                <label class="gm-editor__field">
                    Type
                    <select v-model="selectedNpcType">
                        <option value="common">Common</option>
                        <option value="guard">Guard</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Name
                    <input v-model="selectedNpcName" maxlength="32" placeholder="NPC name">
                </label>
                <GuardEquipment v-if="selectedNpcType === 'guard'" v-model="guardEquipment" field-class="gm-editor__field" />
            </fieldset>

            <p class="gm-editor__hint">Choose a name, then click a free tile to place the NPC. Click an existing NPC to edit it.</p>
        </template>
    </section>
</template>

<script setup>
import { watch } from 'vue'
import { GMManager } from '@/gm/GM'
import GuardEquipment from './GuardEquipment.vue'

const selectedNpcName = GMManager.selectedNpcName
const selectedNpcType = GMManager.selectedNpcType
const selectedNpc = GMManager.selectedNpc
const guardEquipment = GMManager.guardEquipment

watch(selectedNpcType, (type, previousType) => {
    if (type === 'guard' && !selectedNpcName.value.trim()) {
        selectedNpcName.value = 'Guard'
    } else if (previousType === 'guard' && type !== 'guard' && selectedNpcName.value === 'Guard') {
        selectedNpcName.value = ''
    }
})

const cancelSelectedNpc = () => {
    GMManager.cancelSelectedNpc()
}

const openNpcDetailsDialog = () => {
    GMManager.openNpcDetails()
}
</script>
