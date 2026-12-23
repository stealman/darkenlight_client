<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ toolName }}</strong>
            <small v-if="editingTree">X {{ editingTree.x }} · Z {{ editingTree.z }}</small>
        </header>

        <fieldset v-if="!indoor && (editingTree || selectedTree > 0)" class="gm-editor__fields gm-editor__fields--compact">
            <legend>Tree appearance</legend>
            <label class="gm-editor__field">
                Level (1–{{ WOOD_BY_TREE_LEVEL.length }})
                <input ref="treeLevelInput" v-model.number="GMManager.treeLevel.value" type="number" min="1" :max="WOOD_BY_TREE_LEVEL.length" step="1"
                    @change="GMManager.saveTreeLevel()" @keydown.m.exact.prevent="moveFromLevelInput">
            </label>
            <template v-if="editedTreeType">
                <label class="gm-editor__field">
                    Size
                    <input v-model.number="GMManager.treeSize.value" type="number" :min="treeSizeStepBase" :max="TREE_SIZE_MAX" step="0.1"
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

        <template v-if="!indoor && editingTree">
            <div class="gm-editor__actions">
                <button type="button" class="dialog-button" aria-keyshortcuts="M" :aria-pressed="movingTree"
                    @click="GMManager.toggleSelectionMove()">{{ movingTree ? 'Cancel move' : 'Move' }}</button>
                <button type="button" class="dialog-button gm-editor__danger" @click="GMManager.deleteTree(editingTree.x, editingTree.z)">Delete</button>
                <button class="dialog-button" @click="selectNone()">Close</button>
            </div>
            <p v-if="movingTree" class="gm-editor__hint">Click a land tile without a tree. Press Esc to cancel.</p>
            <p v-else class="gm-editor__hint">Changes are saved automatically.</p>
        </template>

        <template v-else>
            <fieldset class="gm-editor__fields gm-editor__fields--compact">
                <legend>Tools</legend>
                <button type="button" class="dialog-button" :aria-pressed="!grassTool && selectedTree === 0 && selectedShrub === 0" @click="selectNone()">Select</button>
                <button v-if="!indoor" type="button" class="dialog-button" :aria-pressed="grassTool === 'exclude'" @click="toggleGrassTool('exclude')">No grass</button>
                <button v-if="!indoor" type="button" class="dialog-button" :aria-pressed="grassTool === 'force'" @click="toggleGrassTool('force')">Force grass</button>
                <button type="button" class="dialog-button gm-editor__danger" :aria-pressed="selectedTree === -1 && selectedShrub === -1" @click="selectDelete()">Delete</button>
                <p v-if="grassTool === 'exclude'" class="gm-editor__hint gm-editor__full">Click a tile to toggle its grass exclusion.</p>
                <p v-else-if="grassTool === 'force'" class="gm-editor__hint gm-editor__full">Click a tile to cycle through small, medium, large, 3 tufts, 5 tufts, and automatic cover.</p>
                <p v-else-if="selectedTree === -1" class="gm-editor__hint gm-editor__full">Click an object on the map to delete it.</p>
                <p v-else-if="!indoor" class="gm-editor__hint gm-editor__full">
                    {{ selectedTree > 0 || selectedShrub > 0 ? 'Click a tile to place, or click a tree to edit it.' : 'Click an existing tree to edit it.' }}
                </p>
            </fieldset>

            <fieldset v-if="!indoor" class="gm-editor__fields gm-editor__fields--compact">
                <legend>Trees</legend>
                <button v-for="(types, species) in WORLD_TREE_TYPES" :key="species" type="button"
                    class="dialog-button" :aria-pressed="selectedTree === types.ids[0]" @click="selectTree(types.ids[0])">
                    {{ TREE_SPECIES[species].name }}
                </button>
            </fieldset>

            <fieldset v-if="!indoor" class="gm-editor__fields">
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

            <fieldset v-if="indoor" class="gm-editor__fields gm-editor__fields--compact">
                <legend>Cavern features</legend>
                <button v-if="!editingArchway" type="button" class="dialog-button" :aria-pressed="selectedShrub === CAVERN_ARCHWAY_STATIC_ID"
                    @click="selectDebris(CAVERN_ARCHWAY_STATIC_ID)">Archway</button>
                <template v-if="selectedShrub === CAVERN_ARCHWAY_STATIC_ID && !editingArchway">
                    <label class="gm-editor__field">
                        Opening width
                        <select v-model.number="archwayLength">
                            <option v-for="length in 3" :key="length" :value="length">{{ length }}</option>
                        </select>
                    </label>
                    <label class="gm-editor__field">
                        Span along
                        <select v-model="archwayOrientation">
                            <option>X</option>
                            <option>Z</option>
                        </select>
                    </label>
                    <p class="gm-editor__hint gm-editor__full">Click the first tile of the opening along the chosen axis. The supports add one tile on either side.</p>
                </template>
                <label v-if="editingArchway || selectedShrub === CAVERN_ARCHWAY_STATIC_ID" class="gm-editor__field">
                    Precision
                    <select v-model.number="archwayPrecision">
                        <option v-for="precision in 10" :key="precision" :value="precision">{{ precision === 1 ? '1 · Natural' : precision === 10 ? '10 · Smooth' : precision }}</option>
                    </select>
                </label>
                <button v-if="editingArchway" type="button" class="dialog-button" @click="selectNone()">Close</button>
            </fieldset>

            <fieldset v-if="indoor" class="gm-editor__fields gm-editor__fields--compact">
                <legend>Spider nests</legend>
                <div class="gm-editor__actions gm-editor__full">
                    <button v-for="size in 5" :key="size" type="button" class="dialog-button"
                        :aria-label="'Spider nest size ' + size"
                        :aria-pressed="(selectedShrub === SPIDER_NEST_STATIC_ID || editingNest) && nestSize === size"
                        @click="selectNestSize(size)">{{ size }}</button>
                </div>
                <template v-if="editingNest || selectedShrub === SPIDER_NEST_STATIC_ID">
                    <label class="gm-editor__field">
                        Egg theme
                        <select v-model="nestTheme">
                            <option v-for="theme in SPIDER_NEST_THEMES" :key="theme">{{ theme }}</option>
                        </select>
                    </label>
                    <label v-if="nestTheme === 'Cavern'" class="gm-editor__field">
                        Egg color
                        <select v-model="nestColor">
                            <option value="">Random</option>
                            <option v-for="color in SPIDER_NEST_COLORS" :key="color">{{ color }}</option>
                        </select>
                    </label>
                    <label v-for="axis in ['X', 'Y', 'Z']" :key="axis" class="gm-editor__field">
                        Offset {{ axis }}
                        <input v-model.lazy.number="nestOffset['offset' + axis]" type="number" step="0.01"
                            :min="-SPIDER_NEST_OFFSET_LIMIT" :max="SPIDER_NEST_OFFSET_LIMIT">
                    </label>
                </template>
                <button v-if="editingNest" type="button" class="dialog-button" @click="selectNone()">Close</button>
                <p v-else-if="selectedShrub === SPIDER_NEST_STATIC_ID" class="gm-editor__hint gm-editor__full">Click a floor tile to place a nest. Near a wall, silk attaches to the rock.</p>
            </fieldset>

            <fieldset v-if="indoor" class="gm-editor__fields gm-editor__fields--compact">
                <legend>Pile of trash</legend>
                <div class="gm-editor__actions gm-editor__full">
                    <button v-for="size in 5" :key="size" type="button" class="dialog-button"
                        :aria-label="'Trash pile size ' + size"
                        :aria-pressed="(selectedShrub === TRASH_PILE_STATIC_ID || editingTrash) && trashSize === size"
                        @click="selectTrashSize(size)">{{ size }}</button>
                </div>
                <button v-if="editingTrash" type="button" class="dialog-button" @click="selectNone()">Close</button>
                <p v-else-if="selectedShrub === TRASH_PILE_STATIC_ID" class="gm-editor__hint gm-editor__full">Click a floor tile to place a pile.</p>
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
import { WOOD_BY_TREE_LEVEL } from '@game/game/mechanics/gathering'
import { TREE_SPECIES, WORLD_TREE_TYPES } from '@/babylon/world/trees/treeSpecies'
import { computed, ref, watch, nextTick } from 'vue'
import { TreeManager } from '@/babylon/world/treeManager'
import { defaultTreeFoliage, treeFoliageOptions, TREE_SIZE_MIN, TREE_SIZE_MAX } from '@game/world/treeAppearance'
import { CAVERN_ARCHWAY_STATIC_ID } from '@game/world/statics/cavernArchway'
import { normalizeSpiderNestOffset, SPIDER_NEST_COLORS, SPIDER_NEST_OFFSET_LIMIT, SPIDER_NEST_STATIC_ID, SPIDER_NEST_THEMES } from '@game/world/statics/spiderNest'
import { TRASH_PILE_STATIC_ID } from '@game/world/statics/trashPile'

const treeLevelInput = ref(null)
watch(GMManager.editingTree, async (tree) => {
    if (!tree) return
    await nextTick()
    treeLevelInput.value?.focus()
    treeLevelInput.value?.select()
})

const editingTree = GMManager.editingTree
const movingTree = GMManager.movingTree
// Selection focuses the level input, where global editor shortcuts are suspended.
function moveFromLevelInput(event) {
    if (!event.repeat && GMManager.toggleSelectionMove()) event.target.blur()
}

// Native spinners count steps from min. Keep the hundredths of hand-set sizes such as 1.55.
const treeSizeStepBase = computed(() => {
    const hundredths = Math.round(Number(GMManager.treeSize.value) * 100) % 10
    return Math.max(TREE_SIZE_MIN, (hundredths || 10) / 100)
})
const selectedTree = GMManager.selectedTree
const selectedShrubType = ref("")
const selectedShrub = GMManager.selectedShrub
const grassTool = GMManager.grassTool
const indoor = GMManager.indoorTerrain
const archwayLength = GMManager.cavernArchwayLength
const archwayOrientation = GMManager.cavernArchwayOrientation
const archwayPrecision = GMManager.cavernArchwayPrecision
const editingArchway = computed(() => GMManager.editingStatic.value?.type === CAVERN_ARCHWAY_STATIC_ID)
const editingNest = computed(() => GMManager.editingStatic.value?.type === SPIDER_NEST_STATIC_ID)
const editingTrash = computed(() => GMManager.editingStatic.value?.type === TRASH_PILE_STATIC_ID)
const trashSize = GMManager.trashPileSize
const nestSize = GMManager.spiderNestSize
const nestColor = GMManager.spiderNestColor
const nestTheme = GMManager.spiderNestTheme
const nestOffset = GMManager.spiderNestOffset
const editedTreeType = computed(() => {
    const tree = editingTree.value
    return tree ? TreeManager.getTreeAt(tree.x, tree.z)?.type : selectedTree.value > 0 ? selectedTree.value : undefined
})

const toolName = computed(() => {
    if (editingArchway.value) return 'Edit archway'
    if (editingNest.value) return 'Edit spider nest'
    if (editingTrash.value) return 'Edit trash pile'
    if (editingTree.value) return movingTree.value ? 'Move tree' : 'Edit tree'
    if (grassTool.value) return 'Paint grass cover'
    if (selectedTree.value === -1) return 'Delete an object'
    if (selectedTree.value > 0) return 'Place a tree'
    if (selectedShrubType.value) return 'Place a shrub'
    if (selectedShrub.value === CAVERN_ARCHWAY_STATIC_ID) return 'Place an archway'
    if (selectedShrub.value === SPIDER_NEST_STATIC_ID) return 'Place a spider nest'
    if (selectedShrub.value === TRASH_PILE_STATIC_ID) return 'Place a trash pile'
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
    GMManager.clearStaticSelection()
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

const selectNestSize = (size) => {
    if (!editingNest.value && selectedShrub.value !== SPIDER_NEST_STATIC_ID) {
        selectDebris(SPIDER_NEST_STATIC_ID)
        Object.assign(nestOffset, normalizeSpiderNestOffset())
    }
    nestSize.value = size
}

const selectTrashSize = (size) => {
    if (!editingTrash.value && selectedShrub.value !== TRASH_PILE_STATIC_ID) selectDebris(TRASH_PILE_STATIC_ID)
    trashSize.value = size
}

const selectDelete = () => {
    GMManager.clearStaticSelection()
    grassTool.value = null
    GMManager.editingTree.value = null
    selectedTree.value = -1
    selectedShrub.value = -1
    selectedShrubType.value = ""
}
watch(indoor, selectNone)
</script>
