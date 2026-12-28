<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ editorTitle }}</strong>
            <small v-if="draftTile">X {{ draftTile.x }} · Z {{ draftTile.z }}</small>
        </header>

        <label class="gm-editor__field">
            Action
            <select v-model="action">
                <option value="ADD">Place</option>
                <option value="EDIT">Edit</option>
                <option value="REMOVE_ON_TILE">Delete all on tile</option>
            </select>
        </label>

        <template v-if="action !== 'REMOVE_ON_TILE'">
            <fieldset class="gm-editor__fields">
                <legend>Equipment</legend>
                <label class="gm-editor__field">
                    Category
                    <select v-model="category">
                        <option value="WEAPON">Weapon</option>
                        <option value="PALE_WEAPON">Pale weapon</option>
                        <option value="ARMOR">Armor</option>
                        <option value="TOOL">Tool</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Item
                    <select v-model.number="codebookId" :disabled="availableItems.length === 0">
                        <option v-for="item in availableItems" :key="item.type + '-' + item.id" :value="item.id">
                            {{ item.id }} - {{ getItemName(item) }}
                        </option>
                    </select>
                </label>
            </fieldset>

            <fieldset class="gm-editor__fields gm-editor__fields--compact">
                <legend>Position offset</legend>
                <label v-for="axis in axes" :key="axis" class="gm-editor__field">
                    {{ axis.toUpperCase() }}
                    <input v-model.number="offset[axis]" type="number" step="0.05" min="-16" max="16" @focus="selectInputContent">
                </label>
            </fieldset>

            <fieldset class="gm-editor__fields gm-editor__fields--compact">
                <legend>Rotation (degrees)</legend>
                <label v-for="axis in axes" :key="axis" class="gm-editor__field">
                    {{ axis.toUpperCase() }}
                    <input v-model.number="rotation[axis]" type="number" step="5" @focus="selectInputContent">
                </label>
            </fieldset>
        </template>

        <template v-if="action !== 'REMOVE_ON_TILE' && draftTile">
            <div class="gm-editor__actions">
                <button class="dialog-button gm-editor__primary" @click="saveDraft">{{ action === 'ADD' ? 'Place' : 'Save' }}</button>
                <button class="dialog-button" @click="cancelDraft">Cancel</button>
            </div>
            <p class="gm-editor__hint">Changes are previewed on the map.</p>
        </template>
        <p v-else class="gm-editor__hint">
            {{ action === 'ADD' ? 'Click a tile to preview the placement.' : action === 'EDIT' ? 'Click a tile to edit its first equipment decoration.' : 'Click a tile to delete all its equipment decorations.' }}
        </p>
    </section>
</template>

<script setup>
import { computed, watch } from 'vue'
import { GMManager } from '@/gm/GM'
import { t } from '@/i18n'
import { EquipManager } from '@/babylon/item/equipManager'
import { handTools } from '@game/world/handTools'
import { paleWeaponDecorations } from '@game/world/equipmentDecorations'

const axes = ['x', 'y', 'z']
const action = GMManager.equipmentDecorationAction
const category = GMManager.equipmentDecorationCategory
const codebookId = GMManager.equipmentDecorationCodebookId
const offset = GMManager.equipmentDecorationOffset
const rotation = GMManager.equipmentDecorationRotation
const draftTile = GMManager.equipmentDecorationDraftTile
const actionTitles = {ADD: 'Place equipment', EDIT: 'Edit equipment', REMOVE_ON_TILE: 'Delete equipment from a tile'}
const editorTitle = computed(() => actionTitles[action.value])
const availableItems = computed(() => {
    if (category.value === 'TOOL') return handTools
    if (category.value === 'PALE_WEAPON') return paleWeaponDecorations
    return GMManager.itemCodebook.value.filter((item) =>
        item.type === category.value && item.modelId !== undefined && EquipManager.itemTypes.has(item.modelId),
    )
})

const getItemName = (item) => {
    if (item.type === 'TOOL' || item.type === 'PALE_WEAPON') return item.name
    const section = item.type === 'WEAPON' ? 'weapons' : 'armors'
    const key = `items.${section}.${item.name}`
    const localized = t(key)
    return localized === key ? item.name : localized
}

const selectInputContent = (event) => event.target.select()

watch(availableItems, (items) => {
    if (items.length > 0 && !items.some((item) => item.id === codebookId.value)) {
        codebookId.value = items[0].id
    }
}, {immediate: true})

watch([category, codebookId, offset, rotation], () => {
    GMManager.refreshEquipmentDecorationPreview()
}, {deep: true})

watch(action, () => {
    GMManager.cancelEquipmentDecorationDraft()
})

const saveDraft = () => GMManager.saveEquipmentDecorationDraft()
const cancelDraft = () => GMManager.cancelEquipmentDecorationDraft()
</script>
