<template>
    <section class="gm-editor">
        <header class="gm-editor__header">
            <strong>{{ editingStatic ? (moving ? 'Move ' : 'Edit ') + objectName : 'Place a static object' }}</strong>
            <small v-if="editingStatic">X {{ editingStatic.position.x }} · Z {{ editingStatic.position.z }}</small>
        </header>

        <label v-if="editingStatic && pickedStaticObjects.length > 1" class="gm-editor__field">
            Objects on tile ({{ pickedStaticObjects.length }})
            <select :value="pickedStaticIndex" :disabled="moving"
                @change="GMManager.beginStaticEdit(pickedStaticObjects[$event.target.value], GMManager.staticPickTile.value)">
                <option v-for="(object, index) in pickedStaticObjects" :key="index" :value="index">
                    {{ index + 1 }} · {{ nameFor(object.type) }} ({{ object.position.x }}, {{ object.position.z }})
                </option>
            </select>
        </label>

        <fieldset v-if="!editingStatic" class="gm-editor__fields">
            <legend>Object</legend>
            <label class="gm-editor__field">
                Category
                <select :value="selectedObjectType" @change="$event.target.value ? selectObjectType($event.target.value) : selectNone()">
                    <option value="">None · select on map</option>
                    <option value="FIREPLACE">Fireplace</option>
                    <option value="ENTRANCE">Entrance</option>
                    <option value="TORCH">Torch</option>
                    <option value="CRYSTAL">Cavern Crystals</option>
                    <option value="CAMP">Camp Props</option>
                    <option value="CONTAINERS">Containers</option>
                    <option value="RUINS">Ruins</option>
                    <option value="PRIMITIVE_CAMP">Primitive Camp</option>
                    <option value="CEMETERY">Cemetery</option>
                    <option value="REMAINS">Human Remains</option>
                    <option value="SIGNPOST">Wooden Signpost</option>
                    <option value="SURFACE">Flexible Surfaces</option>
                    <option value="BIOME">Biome</option>
                </select>
            </label>
            <label v-if="selectedObjectType && selectedObjectType !== 'SIGNPOST' && categoryObjects.length" class="gm-editor__field">
                Type
                <select :value="selectedObject" @change="selectObject($event.target.value)">
                    <option v-for="obj in categoryObjects" :key="obj.id" :value="obj.id">
                        {{ obj.name }}
                    </option>
                </select>
            </label>
            <small v-if="selectedObjectType === 'BIOME'" class="gm-editor__hint gm-editor__full">
                {{ cavernBiomeName ?? 'No biome objects available here.' }}
            </small>
        </fieldset>

        <fieldset v-if="selectedObject === CAVERN_CRYSTAL_STATIC_ID" class="gm-editor__fields">
            <legend>Crystal Rosette</legend>
            <label class="gm-editor__field">
                Size
                <select v-model.number="crystal.crystalSize">
                    <option v-for="(label, i) in ['Single', 'Pair', 'Cluster', 'Fan', 'Rosette']" :key="i" :value="i + 1">
                        {{ i + 1 }} · {{ label }}
                    </option>
                </select>
            </label>
            <label class="gm-editor__field">
                Color
                <input type="color" v-model.lazy="crystal.crystalColor">
            </label>
            <div class="gm-editor__full crystal-colors">
                <button v-for="(color, name) in crystalColors" :key="color" type="button" :title="name" :aria-label="name"
                    :aria-pressed="crystal.crystalColor === color" :style="{background: color}"
                    @click="crystal.crystalColor = color"></button>
            </div>
            <label class="gm-editor__field">
                Placement
                <select :value="GMManager.crystalPlacement" @change="GMManager.setCrystalPlacement($event.target.value)">
                    <option value="wall">Wall</option>
                    <option value="wallBase">Wall Base</option>
                    <option value="floor">Floor</option>
                </select>
            </label>
            <label class="gm-editor__field">
                Light height
                <select v-model.number="crystal.crystalLightHeight">
                    <option :value="0">Auto ({{ GMManager.crystalPlacement === 'wall' ? 'mount' : CRYSTAL_DEFAULT_LIGHT_HEIGHT }})</option>
                    <option v-for="height in CRYSTAL_LIGHT_HEIGHTS" :key="height" :value="height">{{ height }}</option>
                </select>
            </label>
            <label v-if="GMManager.crystalPlacement === 'wall'" class="gm-editor__field gm-editor__full">
                Height on wall
                <select v-model.number="crystal.crystalHeight">
                    <option v-for="(label, i) in ['Low', 'Lower', 'Middle', 'Upper', 'High']" :key="i" :value="i + 1">
                        {{ i + 1 }} · {{ label }}
                    </option>
                </select>
            </label>
            <label v-for="field in crystalLights" :key="field.key" class="gm-editor__field">
                {{ field.name }}
                <select v-model.number="crystal[field.key]">
                    <option :value="0">Auto ({{ crystalPreset[field.preset] }})</option>
                    <option v-for="level in 10" :key="level" :value="level">{{ level }}</option>
                </select>
            </label>
            <small class="gm-editor__hint gm-editor__full">Light height is measured from the floor. Auto intensity and range follow size.</small>
        </fieldset>

        <fieldset v-if="selectedObject === TRASH_PILE_STATIC_ID" class="gm-editor__fields">
            <legend>Pile of trash</legend>
            <label class="gm-editor__field">
                Size
                <select v-model.number="trashSize">
                    <option v-for="size in 5" :key="size" :value="size">{{ size }}</option>
                </select>
            </label>
        </fieldset>

        <fieldset v-if="selectedObject === STONE_OBSTACLE_STATIC_ID" class="gm-editor__fields">
            <legend>Stone Obstacle</legend>
            <label class="gm-editor__field">
                Length
                <select v-model.number="stoneObstacleLength">
                    <option v-for="length in 3" :key="length" :value="length">{{ length }}</option>
                </select>
            </label>
            <label class="gm-editor__field">
                Orientation
                <select v-model="stoneObstacleOrientation">
                    <option>X</option>
                    <option>Z</option>
                </select>
            </label>
            <label class="gm-editor__field gm-editor__full">
                {{ t('stoneObstacle.requirementMode') }}
                <select v-model="stoneObstacleRequirements.requirementMode">
                    <option value="all">{{ t('stoneObstacle.requireAll') }}</option>
                    <option value="any">{{ t('stoneObstacle.requireAny') }}</option>
                </select>
            </label>
        </fieldset>

        <template v-if="selectedObject === STONE_OBSTACLE_STATIC_ID">
            <fieldset class="gm-editor__fields">
                <legend>{{ t('stoneObstacle.livingPartyMembers') }}</legend>
                <label class="gm-editor__check gm-editor__full">
                    <input v-model="stoneObstacleRequirements.requireLivingPartyMembers" type="checkbox">
                    {{ t('stoneObstacle.activeRequirement') }}
                </label>
                <label class="gm-editor__field gm-editor__full">
                    {{ t('stoneObstacle.minimum') }}
                    <input v-model.lazy.number="stoneObstacleRequirements.minimumLivingPartyMembers" type="number" min="1" step="1"
                        :disabled="!stoneObstacleRequirements.requireLivingPartyMembers"
                        :placeholder="STONE_OBSTACLE_DEFAULT_REQUIREMENTS.minimumLivingPartyMembers">
                </label>
                <label class="gm-editor__field">
                    {{ t('stoneObstacle.failureCs') }}
                    <input v-model.lazy.trim="stoneObstacleRequirements.partyMembersFailureCs" type="text"
                        :disabled="!stoneObstacleRequirements.requireLivingPartyMembers"
                        :maxlength="STONE_OBSTACLE_FAILURE_TEXT_LIMIT" :placeholder="t('stoneObstacle.defaultFailure')">
                </label>
                <label class="gm-editor__field">
                    {{ t('stoneObstacle.failureEn') }}
                    <input v-model.lazy.trim="stoneObstacleRequirements.partyMembersFailureEn" type="text"
                        :disabled="!stoneObstacleRequirements.requireLivingPartyMembers"
                        :maxlength="STONE_OBSTACLE_FAILURE_TEXT_LIMIT" :placeholder="t('stoneObstacle.defaultFailure')">
                </label>
            </fieldset>
            <fieldset class="gm-editor__fields">
                <legend>{{ t('stoneObstacle.totalPartyStrength') }}</legend>
                <label class="gm-editor__check gm-editor__full">
                    <input v-model="stoneObstacleRequirements.requirePartyStrength" type="checkbox">
                    {{ t('stoneObstacle.activeRequirement') }}
                </label>
                <label class="gm-editor__field gm-editor__full">
                    {{ t('stoneObstacle.minimum') }}
                    <input v-model.lazy.number="stoneObstacleRequirements.minimumPartyStrength" type="number" min="0" step="any"
                        :disabled="!stoneObstacleRequirements.requirePartyStrength"
                        :placeholder="STONE_OBSTACLE_DEFAULT_REQUIREMENTS.minimumPartyStrength">
                </label>
                <label class="gm-editor__field">
                    {{ t('stoneObstacle.failureCs') }}
                    <input v-model.lazy.trim="stoneObstacleRequirements.partyStrengthFailureCs" type="text"
                        :disabled="!stoneObstacleRequirements.requirePartyStrength"
                        :maxlength="STONE_OBSTACLE_FAILURE_TEXT_LIMIT" :placeholder="t('stoneObstacle.defaultFailure')">
                </label>
                <label class="gm-editor__field">
                    {{ t('stoneObstacle.failureEn') }}
                    <input v-model.lazy.trim="stoneObstacleRequirements.partyStrengthFailureEn" type="text"
                        :disabled="!stoneObstacleRequirements.requirePartyStrength"
                        :maxlength="STONE_OBSTACLE_FAILURE_TEXT_LIMIT" :placeholder="t('stoneObstacle.defaultFailure')">
                </label>
            </fieldset>
        </template>

        <fieldset v-if="hasCampFacing || selectedObjectType === 'TORCH' || selectedObjectType === 'ENTRANCE'" class="gm-editor__fields">
            <legend>Placement</legend>
            <label class="gm-editor__field">
                {{ selectedObjectType === 'ENTRANCE' ? (passage && Renderer.environmentType === 'indoor' ? 'Open side' : 'Wall direction') : 'Direction' }}
                <select v-if="selectedObjectType === 'TORCH'" v-model="torchFacing">
                    <option v-for="direction in directions" :key="direction">{{ direction }}</option>
                </select>
                <select v-else-if="selectedObjectType === 'ENTRANCE'" v-model="entranceFacing">
                    <option v-for="direction in directions" :key="direction">{{ direction }}</option>
                </select>
                <select v-else v-model="campObjectFacing">
                    <option v-for="direction in directions" :key="direction">{{ direction }}</option>
                </select>
            </label>
            <label v-if="primitiveCampInfo.has(selectedObject)" class="gm-editor__check">
                <input v-model="woodland" type="checkbox"> Woodland finish
            </label>
            <label v-if="selectedObjectType === 'ENTRANCE' && Renderer.environmentType === 'indoor'" class="gm-editor__field">
                Passage
                <select v-model="passage">
                    <option value="">Cave entrance</option>
                    <option value="down">Cave descent</option>
                    <option value="up">Cave ascent</option>
                </select>
            </label>
            <label v-else-if="selectedObjectType === 'ENTRANCE'" class="gm-editor__check">
                <input v-model="crypt" type="checkbox"> Crypt façade (outdoor)
            </label>
            <template v-if="selectedObjectType === 'RUINS' || (selectedObjectType === 'ENTRANCE' && Renderer.environmentType !== 'indoor' && crypt)">
                <label class="gm-editor__field">Stone
                    <select v-model="stoneTone">
                        <option value="grey">Grey granite</option>
                        <option value="limestone">Pale limestone</option>
                        <option value="basalt">Dark basalt</option>
                    </select>
                </label>
                <label class="gm-editor__check"><input v-model="overgrown" type="checkbox"> Moss and lichen</label>
                <label class="gm-editor__check"><input v-model="compactRuin" type="checkbox"> Compact ruins</label>
            </template>
            <label v-if="canMountCampLantern" class="gm-editor__check">
                <input v-model="primitiveCampLantern" type="checkbox"> Hanging lantern
            </label>
            <RoofSnowFields v-if="hasPrimitiveCampRoof(selectedObject)" v-model="primitiveCampRoofSnow" />
            <label v-if="canScalePrimitiveCamp(selectedObject)" class="gm-editor__field">
                Size
                <input v-model.number="primitiveCampSize" type="number" :min="PRIMITIVE_CAMP_MIN_SIZE" max="1" step="0.01">
            </label>
            <label v-if="selectedObject === PrimitiveCamp.fence" class="gm-editor__field">
                Fence style
                <select v-model="primitiveCampFenceStyle">
                    <option value="stakes">Mixed stakes</option>
                    <option value="rails">Plank rails</option>
                    <option value="hide">Hide patch</option>
                </select>
            </label>
            <label v-if="selectedObject === PrimitiveCamp.fence" class="gm-editor__field">
                Diagonal
                <select v-model.number="primitiveCampDiagonal">
                    <option :value="0">Straight</option>
                    <option :value="-1">?45?</option>
                    <option :value="1">+45?</option>
                </select>
            </label>
            <label v-if="selectedObject === 303" class="gm-editor__field">
                Log length
                <select v-model.number="logPileLength">
                    <option v-for="length in 3" :key="length" :value="length">{{ length }}</option>
                </select>
            </label>
            <label v-if="selectedObject === 301" class="gm-editor__check">
                <input v-model="benchFur" type="checkbox"> Fur on seat
            </label>
            <label v-if="selectedObject === WALL_TORCH_STATIC_ID" class="gm-editor__field">
                Height above floor
                <input v-model.number="torchMountHeight" type="number" min="-10" max="10" step="0.05" @focus="selectInputContent">
            </label>
            <label v-if="selectedObject === 324" class="gm-editor__check">
                <input v-model="cemeteryMourner" type="checkbox"> Hooded mourner
            </label>
            <label v-if="selectedObject === STONE_FRAME_GRAVE_STATIC_ID" class="gm-editor__check">
                <input v-model="graveSlabDisplaced" type="checkbox"> Displaced slab
            </label>
        </fieldset>

        <template v-if="selectedObject === WALL_TORCH_STATIC_ID">
            <fieldset class="gm-editor__fields gm-editor__fields--compact">
                <legend>Position offset</legend>
                <label v-for="axis in torchOffsetAxes" :key="axis" class="gm-editor__field">
                    {{ axis.toUpperCase() }}
                    <input v-model.number="torchOffset[axis]" type="number" step="0.05" :min="-WALL_TORCH_OFFSET_LIMIT"
                        :max="WALL_TORCH_OFFSET_LIMIT" @focus="selectInputContent">
                </label>
            </fieldset>
            <fieldset class="gm-editor__fields gm-editor__fields--compact">
                <legend>Rotation (degrees)</legend>
                <label v-for="axis in torchRotationAxes" :key="axis" class="gm-editor__field">
                    {{ axis.toUpperCase() }}
                    <input v-model.number="torchRotation[axis]" type="number" step="5" @focus="selectInputContent">
                </label>
            </fieldset>
        </template>

        <template v-if="selectedObject === TIMBER_BEAM_STATIC_ID">
            <fieldset v-for="group in timberBeamFields" :key="group.label" class="gm-editor__fields gm-editor__fields--compact">
                <legend>{{ group.label }}</legend>
                <label v-for="axis in torchRotationAxes" :key="axis" class="gm-editor__field">
                    {{ axis.toUpperCase() }}
                    <input v-model.lazy.number="timberBeamTransform[group.prefix + axis.toUpperCase()]"
                        type="number" :step="group.step" :min="group.min" :max="group.max" @focus="selectInputContent">
                </label>
            </fieldset>
        </template>

        <label v-if="selectedObject === 241 || selectedObject === 242" class="gm-editor__check">
            <input v-model="allowWaiting" type="checkbox"> Allow waiting
        </label>

        <fieldset v-if="hasLightSettings" class="gm-editor__fields">
            <legend>Lighting</legend>
            <label class="gm-editor__field">
                Intensity
                <select v-model.number="lightIntensity">
                    <option v-for="level in 10" :key="level" :value="level">{{ level }}</option>
                </select>
            </label>
            <label class="gm-editor__field">
                Range
                <select v-model.number="lightRange">
                    <option v-for="level in 10" :key="level" :value="level">{{ level }}</option>
                </select>
            </label>
        </fieldset>

        <fieldset v-if="selectedObjectType === 'ENTRANCE'" class="gm-editor__fields">
            <legend>Destination</legend>
            <label class="gm-editor__field gm-editor__full">
                World
                <select v-model.number="entranceDestinationWorld">
                    <option v-for="world in teleportWorlds" :key="world.id" :value="world.id">{{ world.name }} ({{ world.id }})</option>
                </select>
            </label>
            <label class="gm-editor__field">X <input v-model.number="entranceDestinationX" type="number" step="1"></label>
            <label class="gm-editor__field">Z <input v-model.number="entranceDestinationZ" type="number" step="1"></label>
        </fieldset>

        <template v-if="selectedObjectType === 'SIGNPOST'">
            <fieldset class="gm-editor__fields">
                <legend>Signpost</legend>
                <label class="gm-editor__field">
                    Signs
                    <select v-model.number="signCount">
                        <option v-for="count in 4" :key="count" :value="count">{{ count }}</option>
                    </select>
                </label>
                <button class="dialog-button" :disabled="areaPicker.loading" @click="refreshSignpostAreas(true)">Refresh areas</button>
                <small class="gm-editor__hint gm-editor__full">{{ areaPicker.loading ? 'Loading subareas...' : areaPicker.currentAreaName }}</small>
                <small v-if="areaPicker.error" class="gm-editor__full" role="alert">{{ areaPicker.error }}</small>
            </fieldset>
            <fieldset v-for="index in signCount" :key="index" class="gm-editor__fields">
                <legend>Sign {{ index }}</legend>
                <label class="gm-editor__field">
                    Subarea
                    <select :value="''" :disabled="areaPicker.loading || !areaPicker.targets.length" @change="selectSignpostArea(index - 1, $event)">
                        <option value="">{{ areaPicker.loading ? 'Loading...' : areaPicker.targets.length ? 'Select a subarea...' : 'No subareas here' }}</option>
                        <option v-for="area in areaPicker.targets" :key="area.id" :value="area.id">{{ '  '.repeat(area.depth) }}{{ area.name }}</option>
                    </select>
                </label>
                <label class="gm-editor__field">
                    Direction
                    <select v-model="signDirections[index - 1]">
                        <option v-for="(direction, value) in SIGNPOST_DIRECTIONS" :key="value" :value="value">{{ t(`signpost.${direction.name}`) }} ({{ value }})</option>
                    </select>
                </label>
                <label class="gm-editor__field gm-editor__full">
                    Text
                    <textarea v-model="signTexts[index - 1]" rows="2" maxlength="256"></textarea>
                </label>
            </fieldset>
        </template>

        <template v-if="editingStatic">
            <div class="gm-editor__actions">
                <button type="button" class="dialog-button" aria-keyshortcuts="M" :aria-pressed="moving"
                    @click="GMManager.toggleSelectionMove()">{{ moving ? 'Cancel move' : 'Move' }}</button>
                <button class="dialog-button gm-editor__danger" aria-keyshortcuts="Delete" @click="GMManager.deleteSelectedStatic()">Delete</button>
                <button class="dialog-button" @click="selectNone()">Close</button>
            </div>
            <p v-if="moving" class="gm-editor__hint">{{ selectedObject === CAVERN_CRYSTAL_STATIC_ID ? crystalHint : 'Click the destination tile.' }}</p>
            <p v-else-if="hasCampFacing || hasLightSettings || selectedObjectType === 'SIGNPOST'
                || selectedObject === STONE_OBSTACLE_STATIC_ID || selectedObject === TIMBER_BEAM_STATIC_ID
                || selectedObject === CAVERN_CRYSTAL_STATIC_ID"
                class="gm-editor__hint">Changes are saved automatically.</p>
        </template>
        <p v-else-if="selectedObject === CAVERN_CRYSTAL_STATIC_ID" class="gm-editor__hint">{{ crystalHint }}</p>
        <p v-else-if="selectedObject === STONE_OBSTACLE_STATIC_ID" class="gm-editor__hint">Click a clear cave floor tile to place the obstacle.</p>
        <p v-else class="gm-editor__hint">
            {{ selectedObject ? 'Click a tile to place the object. Choose None to select an existing object.' : 'Click an existing object to edit it.' }}
        </p>
    </section>
</template>

<script setup>
import { useStaticObjectSelection } from './useStaticObjectSelection'
import { SIGNPOST_DIRECTIONS } from '@/babylon/world/statics/objects/woodenSignpost'
import { t } from '@/i18n'
import { GMManager, pickedStaticIndex, pickedStaticObjects, STONE_FRAME_GRAVE_STATIC_ID } from '@/gm/GM'
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { SignpostAreaPicker, directionToSignpostTarget } from '@/gm/signpostAreaPicker'
import { WorldAreaManager } from '@/data/worldAreaManager'
import { Renderer } from '@/babylon/scene/renderer'
import { MyPlayer } from '@/data/myPlayer'
import { WALL_TORCH_STATIC_ID } from '@/gm/gmObjectTypes'
import { CAVERN_CRYSTAL_STATIC_ID, CRYSTAL_LIGHT_PRESETS, CRYSTAL_LIGHT_HEIGHTS, CRYSTAL_DEFAULT_LIGHT_HEIGHT } from '@game/world/statics/cavernCrystal'
import { humanRemains } from '@game/world/statics/humanRemains'
import { EXTINGUISHED_CAMPFIRE_STATIC_ID } from '@game/world/statics/staticObjectsCb'
import { WALL_TORCH_OFFSET_LIMIT } from '@game/world/statics/wallTorch'
import { ruinProps } from '@game/world/statics/ruins'
import {staticContainers} from '@game/world/statics/staticContainers'
import { primitiveCampInfo, canScalePrimitiveCamp, hasPrimitiveCampRoof, PrimitiveCamp, PRIMITIVE_CAMP_MIN_SIZE,
    normalizePrimitiveCamp, primitiveCampProps } from '@game/world/statics/primitiveCamp'
import RoofSnowFields from './RoofSnowFields.vue'
import { TIMBER_BEAM_STATIC_ID } from '@game/world/statics/timberBeam'
import { TRASH_PILE_STATIC_ID } from '@game/world/statics/trashPile'
import { cavernTerrainRows } from '@game/world/cavernTerrain'
import { STONE_OBSTACLE_DEFAULT_REQUIREMENTS, STONE_OBSTACLE_FAILURE_TEXT_LIMIT, STONE_OBSTACLE_STATIC_ID } from '@game/world/statics/stoneObstacle'

const selectedObjectType = ref("")
const selectedObject = GMManager.selectedStatic
const crystal = GMManager.crystal
const crystalHint = computed(() => GMManager.crystalPlacement === 'floor'
    ? 'Click a clear cavern floor tile. The crystal blocks this tile.'
    : GMManager.crystalPlacement === 'wallBase' ? 'Click a wall to grow crystals at its foot.' : 'Click a cavern wall next to the floor.')
const crystalPreset = computed(() => CRYSTAL_LIGHT_PRESETS[crystal.crystalSize - 1])
const crystalColors = {Turquoise: '#59e5cf', Azure: '#73b5ff', Amethyst: '#ad83ff', Emerald: '#78de88',
    Amber: '#ffc166', Ruby: '#f96871', Quartz: '#edf6fa'}
const crystalLights = [{name: 'Intensity', key: 'lightIntensity', preset: 'intensity'},
    {name: 'Range', key: 'lightRange', preset: 'range'}]
const torchFacing = GMManager.torchFacing
const torchMountHeight = GMManager.torchMountHeight
const torchOffset = GMManager.torchOffset
const torchRotation = GMManager.torchRotation
const torchOffsetAxes = ['x', 'z']
const torchRotationAxes = ['x', 'y', 'z']
const timberBeamTransform = GMManager.timberBeamTransform
const timberBeamFields = [
    {label: 'Position offset', prefix: 'offset', step: 0.05, min: -16, max: 16},
    {label: 'Rotation (degrees)', prefix: 'rotation', step: 1},
    {label: 'Scale', prefix: 'scale', step: 0.05, min: 0.05, max: 20},
]
const selectInputContent = event => event.target.select()
const lightIntensity = GMManager.lightIntensity
const lightRange = GMManager.lightRange
const allowWaiting = GMManager.allowWaiting
const campObjectFacing = GMManager.campObjectFacing
const graveSlabDisplaced = GMManager.graveSlabDisplaced
const cemeteryMourner = GMManager.cemeteryMourner
const logPileLength = GMManager.logPileLength
const benchFur = GMManager.benchFur
const stoneObstacleLength = GMManager.stoneObstacleLength
const stoneObstacleOrientation = GMManager.stoneObstacleOrientation
const stoneObstacleRequirements = GMManager.stoneObstacleRequirements
const currentCavernBiome = GMManager.currentCavernBiome
const cavernBiomeName = computed(() => cavernTerrainRows[currentCavernBiome.value]?.name)
const passage = GMManager.passage
const entranceFacing = GMManager.entranceFacing
const entranceDestinationWorld = GMManager.entranceDestinationWorld
const entranceDestinationX = GMManager.entranceDestinationX
const entranceDestinationZ = GMManager.entranceDestinationZ
const teleportWorlds = computed(() => GMManager.teleportWorlds.value)
const editingStatic = GMManager.editingStatic
const moving = GMManager.movingStatic
const directions = ['-X', '+X', '-Z', '+Z']
const {woodland, crypt, stoneTone, overgrown, compactRuin} = GMManager
const primitiveCampLantern = GMManager.primitiveCampLantern
const primitiveCampRoofSnow = GMManager.primitiveCampRoofSnow
const primitiveCampSize = GMManager.primitiveCampSize
const primitiveCampDiagonal = GMManager.primitiveCampDiagonal
const primitiveCampFenceStyle = GMManager.primitiveCampFenceStyle
const trashSize = GMManager.trashPileSize
const canMountCampLantern = computed(() => normalizePrimitiveCamp(selectedObject.value).lantern !== undefined)
const hasCampFacing = computed(() =>
    (selectedObjectType.value === 'CAMP' && ![308, 310, TIMBER_BEAM_STATIC_ID].includes(selectedObject.value))
    || selectedObjectType.value === 'CONTAINERS'
    || (selectedObjectType.value === 'PRIMITIVE_CAMP' && selectedObject.value !== TRASH_PILE_STATIC_ID)
    || selectedObjectType.value === 'RUINS'
    || selectedObjectType.value === 'REMAINS'
    || selectedObjectType.value === 'SURFACE'
    || (selectedObjectType.value === 'CEMETERY' && ![335, 336, 337].includes(selectedObject.value)),
)
const hasLightSettings = computed(() => selectedObject.value === 241 || selectedObject.value === 242
    || selectedObject.value === 261 || selectedObject.value === 262 || selectedObject.value === 263
    || selectedObject.value === 281 || selectedObject.value === 337)

const areaPicker = reactive(new SignpostAreaPicker())
const refreshSignpostAreas = (force = false) => {
    if (selectedObjectType.value !== 'SIGNPOST' || !MyPlayer.myChar) return
    const pos = MyPlayer.myChar.pos
    const areaId = WorldAreaManager.index.getAt(pos.x, pos.z)?.id ?? null
    areaPicker.refresh(MyPlayer.worldId, areaId, force)
}
const selectSignpostArea = (index, event) => {
    const target = areaPicker.targets.find(area => area.id === Number(event.target.value))
    if (!target) return
    GMManager.signTexts.value[index] = target.name
    const origin = GMManager.editingStatic.value?.renderPosition ?? MyPlayer.myChar?.pos
    if (origin) {
        const direction = directionToSignpostTarget(origin.x, origin.z, target)
        if (direction) GMManager.signDirections.value[index] = direction
    }
    event.target.value = ''
}
watch(() => WorldAreaManager.response.value, data => { if (data) areaPicker.receive(data) }, {flush: 'sync'})
watch(selectedObjectType, () => refreshSignpostAreas(), {immediate: true})
let areaRefreshTimer
onMounted(() => { refreshSignpostAreas(); areaRefreshTimer = setInterval(() => refreshSignpostAreas(), 500) })
onUnmounted(() => { clearInterval(areaRefreshTimer); areaPicker.dispose() })

const signTexts = GMManager.signTexts
const signCount = GMManager.signCount
const signDirections = GMManager.signDirections

const objects = [
    { type: 'SIGNPOST', name: 'Wooden Signpost', id: 404 },
    { type: 'SURFACE', name: 'Cobweb', id: 405 },
    { type: "FIREPLACE", name: "Fireplace Small", id: 241 },
    { type: "FIREPLACE", name: "Fireplace Large", id: 242 },
    { type: "FIREPLACE", name: "Extinguished Campfire", id: EXTINGUISHED_CAMPFIRE_STATIC_ID },
    { type: "TORCH", name: "Wall Torch", id: 261 },
    { type: "TORCH", name: "Torch Stand", id: 262 },
    { type: "TORCH", name: "Lantern Stand", id: 263 },
    { type: 'CRYSTAL', name: 'Crystal Rosette', id: CAVERN_CRYSTAL_STATIC_ID },
    { type: "ENTRANCE", name: "Stone Entrance", id: 281 },
    ...ruinProps.map(({id, name}) => ({type: 'RUINS', name, id})),
    ...primitiveCampProps.map(({id, name}) => ({type: id === PrimitiveCamp.woodScraps ? 'CAMP' : 'PRIMITIVE_CAMP', name, id})),
    { type: 'PRIMITIVE_CAMP', name: 'Pile of trash', id: TRASH_PILE_STATIC_ID },
    { type: "CAMP", name: "Bench 2x1", id: 301 },
    { type: "CAMP", name: "Plank Pile", id: 302 },
    { type: "CAMP", name: "Timber Beam", id: TIMBER_BEAM_STATIC_ID },
    { type: "CAMP", name: "Log Pile", id: 303 },
    { type: "CAMP", name: "Supply Crate", id: 304 },
    ...Array.from(staticContainers, ([id, {name}]) => ({type: 'CONTAINERS', name, id})),
    { type: "CAMP", name: "Hay Stack", id: 306 },
    { type: "CAMP", name: "Stump with Axe", id: 307 },
    { type: "CAMP", name: "Stump", id: 311 },
    { type: "CAMP", name: "Water Trough 1x1", id: 308 },
    { type: "CAMP", name: "Water Trough 2x1", id: 309 },
    { type: "CAMP", name: "Stone Well", id: 310 },
    { type: "CEMETERY", name: "Headstone", id: 321 },
    { type: "CEMETERY", name: "Stone Cross", id: 322 },
    { type: "CEMETERY", name: "Stone Tomb 1x2", id: 323 },
    { type: "CEMETERY", name: "Obelisk / Statue", id: 324 },
    { type: "CEMETERY", name: "Stone Frame Grave", id: STONE_FRAME_GRAVE_STATIC_ID },
    { type: "CEMETERY", name: "Empty Pedestal", id: 333 },
    { type: "CEMETERY", name: "Stone Cross Pedestal", id: 334 },
    { type: "CEMETERY", name: "Fallen Stone Cross", id: 335 },
    { type: "CEMETERY", name: "Fallen Headstone", id: 336 },
    { type: "CEMETERY", name: "Ember Bowl", id: 337 },
    { type: "CEMETERY", name: "Boss Tree — Greyvein Thorn", id: 338 },
    ...Array.from(humanRemains, ([id, {name}]) => ({type: 'REMAINS', name, id})),
    { type: 'BIOME', name: 'Stone Obstacle', id: STONE_OBSTACLE_STATIC_ID, biomes: [0, 1, 2, 3] },
]

const availableObjects = computed(() => objects.filter(obj => !obj.biomes || obj.biomes.includes(currentCavernBiome.value)))
const categoryObjects = computed(() => availableObjects.value.filter(obj => obj.type === selectedObjectType.value))
const nameFor = type => objects.find(obj => obj.id === type)?.name ?? 'static object'
const objectName = computed(() => nameFor(selectedObject.value))

const previouslySelectedObject = objects.find(obj => obj.id === selectedObject.value)
if (previouslySelectedObject) {
    selectedObjectType.value = previouslySelectedObject.type
}

const {selectObjectType, selectObject, selectNone} = useStaticObjectSelection(objects, selectedObject, selectedObjectType, () => availableObjects.value)
watch(selectedObject, () => {
    if (!editingStatic.value) {
        allowWaiting.value = false
        primitiveCampRoofSnow.value = 'auto'
        primitiveCampSize.value = 1
    }
})
watch(currentCavernBiome, () => {
    if (selectedObjectType.value === 'BIOME' && !editingStatic.value
        && !categoryObjects.value.some(obj => obj.id === selectedObject.value)) selectObjectType('BIOME')
})
</script>

<style scoped>
.crystal-colors { display: flex; gap: 6px; }
.crystal-colors button { flex: 1; min-width: 0; height: 24px; padding: 0; border-radius: 3px; }
.crystal-colors button[aria-pressed="true"] { outline: 2px solid currentColor; outline-offset: 1px; }
</style>
