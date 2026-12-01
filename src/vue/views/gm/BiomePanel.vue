<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ toolName }}</strong>
            <small v-if="editingTree">X {{ editingTree.x }} · Z {{ editingTree.z }}</small>
        </header>

        <fieldset v-if="editingTree || selectedTree > 0" class="gm-editor__fields gm-editor__fields--compact">
            <legend>Tree appearance</legend>
            <label class="gm-editor__field">
                Level (1–5)
                <input ref="treeLevelInput" v-model.number="GMManager.treeLevel.value" type="number" min="1" max="5" step="1" @change="GMManager.saveTreeLevel()">
            </label>
            <template v-if="editedTreeType">
                <label class="gm-editor__field">
                    Size
                    <input v-model.number="GMManager.treeSize.value" type="number" :min="TREE_SIZE_MIN" :max="TREE_SIZE_MAX" step="any"
                        placeholder="Auto" @change="GMManager.saveTreeAppearance()">
                </label>
                <label class="gm-editor__field">
                    Foliage
                    <select v-model="GMManager.treeFoliage.value" @change="GMManager.saveTreeAppearance()">
                        <option :value="null">Default ({{ defaultTreeFoliage(editedTreeType) }})</option>
                        <option v-for="option in treeFoliageOptions(editedTreeType)" :key="option">{{ option }}</option>
                    </select>
                </label>
            </template>
        </fieldset>

        <template v-if="editingTree">
            <div class="gm-editor__actions">
                <button class="dialog-button" @click="selectNone()">Close</button>
            </div>
            <p class="gm-editor__hint">Changes are saved automatically.</p>
        </template>

        <template v-else>
            <fieldset class="gm-editor__fields gm-editor__fields--compact">
                <legend>Tools</legend>
                <button type="button" class="dialog-button" :aria-pressed="!grassTool && selectedTree === 0 && selectedShrub === 0" @click="selectNone()">Select</button>
                <button type="button" class="dialog-button" :aria-pressed="grassTool === 'exclude'" @click="toggleGrassTool('exclude')">No grass</button>
                <button type="button" class="dialog-button" :aria-pressed="grassTool === 'force'" @click="toggleGrassTool('force')">Force grass</button>
                <button type="button" class="dialog-button gm-editor__danger" :aria-pressed="selectedTree === -1 && selectedShrub === -1" @click="selectDelete()">Delete</button>
                <p v-if="grassTool === 'exclude'" class="gm-editor__hint gm-editor__full">Click a tile to toggle its grass exclusion.</p>
                <p v-else-if="grassTool === 'force'" class="gm-editor__hint gm-editor__full">Click a tile to cycle through small, medium, large, 3 tufts, 5 tufts, and automatic cover.</p>
                <p v-else-if="selectedTree === -1" class="gm-editor__hint gm-editor__full">Click an object on the map to delete it.</p>
                <p v-else class="gm-editor__hint gm-editor__full">
                    {{ selectedTree > 0 || selectedShrub > 0 ? 'Click a tile to place, or click a tree to edit it.' : 'Click an existing tree to edit it.' }}
                </p>
            </fieldset>

            <fieldset class="gm-editor__fields gm-editor__fields--compact">
                <legend>Trees</legend>
                <button v-for="(types, species) in WORLD_TREE_TYPES" :key="species" type="button"
                    class="dialog-button" :aria-pressed="selectedTree === types.ids[0]" @click="selectTree(types.ids[0])">
                    {{ TREE_SPECIES[species].name }}
                </button>
            </fieldset>

            <fieldset class="gm-editor__fields">
                <legend>Shrubs</legend>
                <label class="gm-editor__field">
                    Size
                    <select :value="selectedShrubType" @change="$event.target.value ? selectShrubType($event.target.value) : selectNone()">
                        <option value="">Select a size</option>
                        <option value="SHRUB2x2">2 × 2</option>
                        <option value="SHRUB1x1_TALL">1 × 1 · tall</option>
                        <option value="SHRUB1x1_SMALL">1 × 1 · small</option>
                    </select>
                </label>
                <label v-if="selectedShrubType" class="gm-editor__field">
                    Variant
                    <select :value="selectedShrub" @change="selectShrub($event.target.value)">
                        <option v-for="shrub in shrubs.filter(shrub => shrub.type === selectedShrubType)" :key="shrub.id" :value="shrub.id">{{ shrub.name }}</option>
                    </select>
                </label>
            </fieldset>

            <fieldset class="gm-editor__fields">
                <legend>Terrain fragments</legend>
                <div class="gm-editor__actions gm-editor__full">
                    <button v-for="(type, index) in [151, 152, 154, 153, 155]" :key="type" type="button"
                        class="dialog-button" :aria-label="'Terrain fragment ' + (index + 1)" :aria-pressed="selectedShrub === type" @click="selectDebris(type)">
                        {{ index + 1 }}
                    </button>
                </div>
            </fieldset>
        </template>
    </section>
</template>

<script setup>

import { GMManager } from '@/gm/GM'
import { TREE_SPECIES, WORLD_TREE_TYPES } from '@/babylon/world/trees/treeSpecies'
import { computed, ref, watch, nextTick } from 'vue'
import { TreeManager } from '@/babylon/world/treeManager'
import { defaultTreeFoliage, treeFoliageOptions, TREE_SIZE_MIN, TREE_SIZE_MAX } from '@game/world/treeAppearance'

const treeLevelInput = ref(null)
watch(GMManager.editingTree, async (tree) => {
    if (!tree) return
    await nextTick()
    treeLevelInput.value?.focus()
    treeLevelInput.value?.select()
})

const editingTree = GMManager.editingTree
const selectedTree = GMManager.selectedTree
const selectedShrubType = ref("")
const selectedShrub = GMManager.selectedShrub
const grassTool = GMManager.grassTool
const editedTreeType = computed(() => {
    const tree = editingTree.value
    return tree ? TreeManager.getTreeAt(tree.x, tree.z)?.type : selectedTree.value > 0 ? selectedTree.value : undefined
})

const toolName = computed(() => {
    if (editingTree.value) return 'Edit tree'
    if (grassTool.value) return 'Paint grass cover'
    if (selectedTree.value === -1) return 'Delete an object'
    if (selectedTree.value > 0) return 'Place a tree'
    if (selectedShrubType.value) return 'Place a shrub'
    if (selectedShrub.value > 0) return 'Place a terrain fragment'
    return 'Biome tools'
})

const shrubs = [
    { type: "SHRUB2x2", name: "Shrub2x2_1", id: 101 },
    { type: "SHRUB2x2", name: "Shrub2x2_2", id: 102 },
    { type: "SHRUB2x2", name: "Shrub2x2_3", id: 103 },
    { type: "SHRUB2x2", name: "Shrub2x2_4", id: 104 },

    { type: "SHRUB1x1_TALL", name: "Shrub1x1_T_1", id: 121 },
    { type: "SHRUB1x1_TALL", name: "Shrub1x1_T_2", id: 122 },
    { type: "SHRUB1x1_TALL", name: "Shrub1x1_T_3", id: 123 },
    { type: "SHRUB1x1_TALL", name: "Shrub1x1_T_4", id: 124 },

    { type: "SHRUB1x1_SMALL", name: "Shrub1x1_S_1", id: 141 },
    { type: "SHRUB1x1_SMALL", name: "Shrub1x1_S_2", id: 142 },
    { type: "SHRUB1x1_SMALL", name: "Shrub1x1_S_3", id: 143 },
    { type: "SHRUB1x1_SMALL", name: "Shrub1x1_S_4", id: 144 },
]

const selectTree = (id) => {
    grassTool.value = null
    GMManager.editingTree.value = null
    selectedTree.value = id
    GMManager.treeSize.value = ''
    GMManager.treeFoliage.value = null
    selectedShrub.value = 0
    selectedShrubType.value = ""
}
const selectShrubType = (type) => {
    grassTool.value = null
    selectedTree.value = 0
    GMManager.editingTree.value = null
    selectedShrubType.value = type

    // Preselect first shrub of that type
    const firstShrub = shrubs.find(s => s.type === type)
    if (firstShrub) {
        selectedShrub.value = firstShrub.id
    }
}

const selectShrub = (id) => {
    GMManager.editingTree.value = null
    selectedShrub.value = parseInt(id)
    selectedTree.value = 0
}

const selectNone = () => {
    grassTool.value = null
    GMManager.editingTree.value = null
    selectedTree.value = 0
    selectedShrub.value = 0
    selectedShrubType.value = ""
}

const toggleGrassTool = (tool) => {
    const next = grassTool.value === tool ? null : tool
    selectNone()
    grassTool.value = next
}

const selectDebris = (type) => {
    selectNone()
    selectedShrub.value = type
}

const selectDelete = () => {
    grassTool.value = null
    GMManager.editingTree.value = null
    selectedTree.value = -1
    selectedShrub.value = -1
    selectedShrubType.value = ""
}
</script>
