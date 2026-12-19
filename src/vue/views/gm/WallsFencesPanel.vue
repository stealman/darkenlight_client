<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ multipleWalls ? 'Edit stone walls' : editingStatic ? (moving ? 'Move ' : 'Edit ') + objectName : 'Place a wall or fence' }}</strong>
            <small v-if="multipleWalls">{{ selectedStoneWallTiles.length }} walls selected</small>
            <small v-else-if="editingStatic">X {{ editingStatic.position.x }} · Z {{ editingStatic.position.z }}</small>
        </header>

        <fieldset v-if="!editingStatic" class="gm-editor__fields">
            <legend>Object</legend>
            <label class="gm-editor__field">
                Type
                <select :value="selectedObjectType" @change="$event.target.value ? selectObjectType($event.target.value) : selectNone()">
                    <option value="">None · select on map</option>
                    <option v-for="(label, type) in objectTypes" :key="type" :value="type">{{ label }}</option>
                </select>
            </label>
            <label v-if="selectedObjectType === 'WALL2' || selectedObjectType === 'WALL3'" class="gm-editor__field">
                Variant
                <select :value="selectedObject" @change="selectObject($event.target.value)">
                    <option v-for="obj in objects.filter(obj => obj.type === selectedObjectType)" :key="obj.id" :value="obj.id">{{ obj.name }}</option>
                </select>
            </label>
        </fieldset>

        <fieldset v-if="multipleWalls && wallBounds" class="gm-editor__fields">
            <legend>Attribute ranges</legend>
            <div class="stone-wall-ranges gm-editor__full">
                <div class="stone-wall-range-row">
                    <span>Orientation</span>
                    <select v-model="wallBounds.orientation" aria-label="Orientation">
                        <option value="–">–</option>
                        <option value="X">X</option>
                        <option value="Z">Z</option>
                    </select>
                </div>
                <div class="stone-wall-range-row">
                    <span></span>
                    <span>From</span>
                    <span>To</span>
                </div>
                <div v-for="(label, attribute) in attributeLabels" :key="attribute" class="stone-wall-range-row">
                    <span>{{ label }}</span>
                    <select v-model="wallBounds.ranges[attribute].min" :aria-label="`${label} from`">
                        <option v-for="value in stoneWallAttributeValues[attribute]" :key="value" :value="value">{{ value }}</option>
                    </select>
                    <select v-model="wallBounds.ranges[attribute].max" :aria-label="`${label} to`">
                        <option v-for="value in stoneWallAttributeValues[attribute]" :key="value" :value="value">{{ value }}</option>
                    </select>
                </div>
                <div class="gm-editor__actions">
                    <button class="dialog-button" :disabled="!canApplyBounds" @click="GMManager.applyStoneWallBounds(wallBounds, 'randomize')">Randomize</button>
                    <button class="dialog-button" :disabled="!canApplyBounds" @click="GMManager.applyStoneWallBounds(wallBounds, 'keepRatio')">Keep Ratio</button>
                </div>
                <span v-if="!validStoneWallBounds(wallBounds)" role="status">Each minimum must be less than or equal to its maximum.</span>
            </div>
        </fieldset>
        <template v-else-if="selectedObjectType === 'STONE_WALL'">
            <fieldset class="gm-editor__fields gm-editor__fields--compact">
                <legend>Geometry</legend>
                <label class="gm-editor__field">
                    Orientation
                    <select v-model="palisadeOrientation">
                        <option value="X">X</option>
                        <option value="Z">Z</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Height
                    <select v-model.number="stoneWallHeight">
                        <option v-for="value in stoneWallAttributeValues.height" :key="value" :value="value">{{ value }}</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Width
                    <select v-model.number="stoneWallWidth">
                        <option v-for="value in stoneWallAttributeValues.width" :key="value" :value="value">{{ value.toFixed(1) }}</option>
                    </select>
                </label>
            </fieldset>
            <fieldset class="gm-editor__fields">
                <legend>Wear</legend>
                <label class="gm-editor__field">
                    Precision
                    <select v-model.number="stoneWallPrecision">
                        <option v-for="value in stoneWallAttributeValues.precision" :key="value" :value="value">{{ value }}</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Damage
                    <select v-model.number="stoneWallDamage">
                        <option v-for="value in stoneWallAttributeValues.damage" :key="value" :value="value">{{ value }}</option>
                    </select>
                </label>
            </fieldset>
        </template>

        <fieldset v-else-if="hasFenceSettings" class="gm-editor__fields">
            <legend>Placement</legend>
            <label v-if="selectedObjectType === 'CEMETERY_FENCE'" class="gm-editor__field">
                Shape
                <select v-model="cemeteryFenceIsCorner">
                    <option :value="false">Double span</option>
                    <option :value="true">Corner</option>
                </select>
            </label>
            <label v-if="selectedObjectType === 'PALISADE_SPIKED'" class="gm-editor__field">
                Facing
                <select v-model="spikedPalisadeFacing">
                    <option value="-X">-X</option>
                    <option value="+X">+X</option>
                    <option value="-Z">-Z</option>
                    <option value="+Z">+Z</option>
                </select>
            </label>
            <label v-else-if="selectedObjectType !== 'CEMETERY_FENCE' || !cemeteryFenceIsCorner" class="gm-editor__field">
                Orientation
                <select v-model="palisadeOrientation">
                    <option value="X">X</option>
                    <option value="Z">Z</option>
                </select>
            </label>
            <label v-if="selectedObjectType === 'CAMP_FENCE'" class="gm-editor__check">
                <input v-model="campFenceDamaged" type="checkbox"> Damaged plank
            </label>
        </fieldset>

        <fieldset v-else-if="selectedObjectType === 'WOODEN_PIER'" class="gm-editor__fields gm-editor__fields--compact">
            <legend>Wooden Pier</legend>
            <label class="gm-editor__field">
                Length
                <select v-model.number="pierLength">
                    <option v-for="n in MAX_PIER_LENGTH" :key="n" :value="n">{{ n }}</option>
                </select>
            </label>
            <label class="gm-editor__field">
                Orientation
                <select v-model="pierOrientation">
                    <option value="X">X</option>
                    <option value="Z">Z</option>
                </select>
            </label>
        </fieldset>

        <fieldset v-else-if="selectedObjectType === 'WALKABLE_BLOCK'" class="gm-editor__fields gm-editor__fields--compact">
            <legend>Walkable block</legend>
            <label class="gm-editor__field">
                Width X
                <select v-model.number="walkableBlockWidthX">
                    <option v-for="width in WALKABLE_BLOCK_WIDTHS" :key="width" :value="width">{{ width.toFixed(1) }}</option>
                </select>
            </label>
            <label class="gm-editor__field">
                Width Z
                <select v-model.number="walkableBlockWidthZ">
                    <option v-for="width in WALKABLE_BLOCK_WIDTHS" :key="width" :value="width">{{ width.toFixed(1) }}</option>
                </select>
            </label>
            <label class="gm-editor__field">
                Height
                <select v-model.number="walkableBlockHeight">
                    <option :value="0.5">0.5</option>
                    <option :value="1">1</option>
                </select>
            </label>
            <label class="gm-editor__field gm-editor__full">
                Material
                <select v-model="walkableBlockMaterial">
                    <option value="WOOD">Wood</option>
                    <option value="STONE_GRAY">Stone Gray</option>
                    <option value="STONE_RED">Stone Red</option>
                </select>
            </label>
        </fieldset>

        <template v-if="editingStatic">
            <div class="gm-editor__actions">
                <button v-if="!multipleWalls" type="button" class="dialog-button" aria-keyshortcuts="M" :aria-pressed="moving"
                    @click="GMManager.toggleSelectionMove()">{{ moving ? 'Cancel move' : 'Move' }}</button>
                <button v-if="!multipleWalls" class="dialog-button gm-editor__danger" aria-keyshortcuts="Delete" @click="GMManager.deleteSelectedStatic()">Delete</button>
                <button class="dialog-button" @click="selectNone()">Close</button>
            </div>
            <p v-if="moving" class="gm-editor__hint">Click the destination tile.</p>
            <p v-else-if="!multipleWalls && hasEditableSettings" class="gm-editor__hint">Changes are saved automatically.</p>
            <p v-if="!moving && selectedObjectType === 'STONE_WALL'" class="gm-editor__hint">Shift-click stone walls to change the selection.</p>
        </template>
        <p v-else class="gm-editor__hint">
            {{ selectedObject ? 'Click an empty tile to place, or click an existing object to edit it.' : 'Click an existing wall or fence to edit it.' }}
        </p>
    </section>
</template>

<script setup>
import { useStaticObjectSelection } from './useStaticObjectSelection'

import { GMManager, selectedStoneWallAttributes, stoneWallAttributeValues, validStoneWallBounds } from '@/gm/GM'
import { MAX_PIER_LENGTH, WOODEN_PIER_STATIC_ID } from '@game/world/statics/woodenPier'
import { WALKABLE_BLOCK_WIDTHS } from '@game/world/statics/walkableBlock'
import { computed, ref, watch } from 'vue'

const selectedObject = GMManager.selectedWallFence
const palisadeOrientation = GMManager.palisadeOrientation
const campFenceDamaged = GMManager.campFenceDamaged
const cemeteryFenceIsCorner = GMManager.cemeteryFenceIsCorner
const stoneWallPrecision = GMManager.stoneWallPrecision
const stoneWallDamage = GMManager.stoneWallDamage
const stoneWallHeight = GMManager.stoneWallHeight
const stoneWallWidth = GMManager.stoneWallWidth
const spikedPalisadeFacing = GMManager.spikedPalisadeFacing
const {pierLength, pierOrientation} = GMManager
const walkableBlockHeight = GMManager.walkableBlockHeight
const walkableBlockWidthX = GMManager.walkableBlockWidthX
const walkableBlockWidthZ = GMManager.walkableBlockWidthZ
const walkableBlockMaterial = GMManager.walkableBlockMaterial
const editingStatic = GMManager.editingStatic
const moving = GMManager.movingStatic
const selectedStoneWallTiles = GMManager.selectedStoneWallTiles
const multipleWalls = computed(() => selectedStoneWallTiles.value.length > 1)
const attributeLabels = {precision: 'Precision', damage: 'Damage', height: 'Height', width: 'Width'}
const wallBounds = ref(null)
const canApplyBounds = computed(() => !!selectedStoneWallAttributes.value && !!wallBounds.value && validStoneWallBounds(wallBounds.value))

watch(selectedStoneWallTiles, () => {
    wallBounds.value = structuredClone(selectedStoneWallAttributes.value)
}, {immediate: true})

const objectTypes = {
    WALL2: 'Wall 2',
    WALL3: 'Wall 3',
    PALISADE: 'Palisade',
    PALISADE_SMALL: 'Small Palisade',
    PALISADE_SPIKED: 'Spiked Palisade',
    CAMP_FENCE: 'Camp Fence',
    CEMETERY_FENCE: 'Cemetery Iron Fence',
    STONE_WALL: 'Stone Wall',
    WOODEN_PIER: 'Wooden Pier',
    WALKABLE_BLOCK: 'Walkable Block',
}
const hasFenceSettings = computed(() => ['PALISADE', 'PALISADE_SMALL', 'PALISADE_SPIKED', 'CAMP_FENCE', 'CEMETERY_FENCE'].includes(selectedObjectType.value))
const hasEditableSettings = computed(() => hasFenceSettings.value || ['STONE_WALL', 'WALKABLE_BLOCK', 'WOODEN_PIER'].includes(selectedObjectType.value))
const objectName = computed(() => ['WALL2', 'WALL3'].includes(selectedObjectType.value)
    ? objects.find(obj => obj.id === selectedObject.value)?.name ?? 'wall'
    : objectTypes[selectedObjectType.value] ?? 'object')

const objects = [
    { type: "WALL2", name: "Wall2_GRAY", id: 201 },
    { type: "WALL2", name: "Wall2_RED", id: 202 },
    { type: "PALISADE", name: "PalisadeWall2", id: 203 },
    { type: "PALISADE_SMALL", name: "PalisadeSmall", id: 204 },
    { type: "PALISADE_SPIKED", name: "PalisadeSpiked", id: 205 },
    { type: "WOODEN_PIER", name: "Wooden Pier", id: WOODEN_PIER_STATIC_ID },
    { type: "WALKABLE_BLOCK", name: "WalkableBlock", id: 206 },
    { type: "CAMP_FENCE", name: "CampFence", id: 207 },
    { type: "CEMETERY_FENCE", name: "CemeteryIronFence", id: 208 },
    { type: "STONE_WALL", name: "StoneWall", id: 210 },

    { type: "WALL3", name: "Wall3_GRAY", id: 221 },
    { type: "WALL3", name: "Wall3_RED", id: 222 },
]

const selectedObjectType = ref(objects.find(obj => obj.id === selectedObject.value)?.type ?? "")
const {selectObjectType, selectObject, selectNone} = useStaticObjectSelection(objects, selectedObject, selectedObjectType)
</script>

<style scoped>
.stone-wall-ranges {
    display: grid;
    gap: 0.4rem;
}

.stone-wall-range-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) repeat(2, minmax(0, 4rem));
    align-items: center;
    gap: 0.5rem;
}

.stone-wall-range-row select {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    padding: 0.2rem;
    text-align: center;
}
</style>
