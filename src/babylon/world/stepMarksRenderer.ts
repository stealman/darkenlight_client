import { Color3, Color4, Engine, ParticleSystem, Scene, Vector3 } from '@babylonjs/core'
import { cavernTerrainForType } from '@game/world/cavernTerrain'
import type { Targetable } from '@/gui/targettingManager'
import { Settings } from '@/settings/settings'
import { MyPlayer } from '@/data/myPlayer'
import { WorldDataManager } from '@/data/worldDataManager'
import { TerrainEnum1 } from '@/babylon/materials'
import { isPartyTarget } from '@/gui/overlay/partyTarget'
import { Lights } from '@/babylon/scene/lights'
import { BuildingManager } from './buildings/buildingManager'
import { cavernBiomes } from './cavernBiomes'
import { BodyImpactDust, getCavernDustTexture } from './cavernDust'
import { StaticsManager } from './statics/staticsManager'
import { TerrainManager } from './terrainManager'
import { WorldRenderer } from './worldRenderer'
import { TERRAIN_STEP_HEIGHT } from './terrainRoofShape'
import { MAX_SOIL_STEPS, MAX_STEP_MARKS, TerrainStepField } from './terrainStepField'
import type { TerrainStep } from './terrainStepField'

// Average albedo of the atlas patches, in linear space for the body material.
const albedo = (r: number, g: number, b: number) => Color3.FromInts(r, g, b).toLinearSpace()
const cavernColors = [albedo(77, 74, 69), albedo(57, 55, 51), albedo(137, 168, 178), albedo(115, 104, 90)]
const snowColor = albedo(218, 232, 250)
const dirtColor = albedo(76, 61, 39)
const mudColor = albedo(93, 77, 56)
const grassColor = albedo(70, 86, 44)
const winterGrassColor = albedo(83, 93, 54)
const rockColor = albedo(75, 76, 78)

function createCavernDust(scene: Scene) {
    // At most six particles per step mark, with up to four marks per second.
    const dust = new ParticleSystem('cavernFootDust', 304, scene)
    // Particles in group 0 draw before the blended rock. Use the finished terrain depth.
    dust.renderingGroupId = 1
    scene.setRenderingAutoClearDepthStencil(dust.renderingGroupId, false)
    dust.particleTexture = getCavernDustTexture(scene)
    dust.emitter = new Vector3()
    dust.emitRate = 0
    dust.manualEmitCount = 0
    dust.updateSpeed = 1 / 60
    dust.minEmitBox.set(-0.15, 0, -0.15)
    dust.maxEmitBox.set(0.15, 0.05, 0.15)
    dust.minLifeTime = 2.1
    dust.maxLifeTime = 3.1
    dust.minEmitPower = 0.50
    dust.maxEmitPower = 0.84
    dust.minInitialRotation = -Math.PI
    dust.maxInitialRotation = Math.PI
    dust.minAngularSpeed = -0.12
    dust.maxAngularSpeed = 0.12
    dust.minScaleX = 1.14
    dust.maxScaleX = 1.42
    dust.minScaleY = 0.73
    dust.maxScaleY = 0.90
    dust.addColorGradient(0, new Color4(0.71, 0.60, 0.45, 0.00576))
    dust.addColorGradient(0.04, new Color4(0.77, 0.67, 0.53, 0.1044), new Color4(0.69, 0.58, 0.45, 0.0792))
    dust.addColorGradient(0.14, new Color4(0.74, 0.64, 0.50, 0.038))
    dust.addColorGradient(0.43, new Color4(0.70, 0.60, 0.48, 0.017))
    dust.addColorGradient(0.80, new Color4(0.68, 0.59, 0.47, 0.007))
    dust.addColorGradient(1, new Color4(0.66, 0.58, 0.47, 0))
    dust.addSizeGradient(0, 0.40, 0.57)
    dust.addSizeGradient(0.15, 1.35, 1.60)
    dust.addSizeGradient(0.39, 2.12, 2.52)
    dust.addSizeGradient(1, 2.48, 2.98)
    dust.addDragGradient(0, 0)
    dust.addDragGradient(0.115, 0.79)
    dust.addDragGradient(0.50, 0.93)
    dust.addDragGradient(1, 0.96)
    dust.blendMode = ParticleSystem.BLENDMODE_STANDARD
    dust.start()
    return dust
}

export const StepMarksRenderer = {
    myStepMarks: new Array<TerrainStep>(),
    otherStepMarks: new Array<TerrainStep>(),
    soilStepMarks: new Array<TerrainStep & {priority: boolean}>(),
    field: null as TerrainStepField | null,
    scene: null as Scene | null,
    cavernDust: null as ParticleSystem | null,
    bodyDust: null as BodyImpactDust | null,
    bodySnow: null as BodyImpactDust | null,
    dirty: true,

    get maxOwnMarks() {
        return Settings.isDetalLevelHigh() ? MAX_STEP_MARKS : 200
    },

    get maxOtherMarks() {
        return Settings.isDetalLevelHigh() ? MAX_STEP_MARKS : 100
    },

    initialize (scene: Scene) {
        this.scene = scene
        this.cavernDust = null
        this.bodyDust = this.bodySnow = null
        const engine = scene.getEngine()
        this.field = engine instanceof Engine && engine.webGLVersion >= 2 && engine.getCaps().textureFloat
            ? new TerrainStepField(scene, engine) : null
        this.soilStepMarks = []
        this.loadFromLocalStorage()
    },

    getSoilStepHeight(map: ReturnType<typeof WorldDataManager.getBlockMap>, footX: number, footZ: number, y: number) {
        const x = Math.round(footX)
        const z = Math.round(footZ)
        const block = map[x]?.[z]
        if (!block || block.snowed || block.shallowWater || block.deepWater || block.stonePath || block.beigeStonePath
            || (block.type !== TerrainEnum1.TERRAIN_DIRT.index && block.type !== TerrainEnum1.TERRAIN_MUDDY_DIRT.index)
            || Math.abs(block.height - y) > TERRAIN_STEP_HEIGHT + 0.02
            || BuildingManager.hasFloorAtTile(x, z) || StaticsManager.getWalkableHeightAtPoint(footX, footZ) > 0) return
        return block.height
    },

    addStepMark(side: string, object: Targetable, yPos: number, rot: number, time: number, inCombat: boolean, visible: boolean): boolean {
        const own = object === MyPlayer.myChar
        const indoor = Lights.indoor
        const marksEnabled = !Settings.isDetalLevelLow()
        const canKickDust = indoor && own && visible
        if (!marksEnabled && !canKickDust) return false
        const {x, z} = object.pos
        const map = WorldDataManager.getBlockMap()
        const block = indoor ? undefined : map[Math.floor(x)]?.[Math.floor(z)]
        const snow = block?.snowed && !block.shallowWater && !block.deepWater
        const canLeaveSoilStep = marksEnabled && visible && !!this.field
        if (!snow && !canLeaveSoilStep && !canKickDust) return false
        const randomize = inCombat ? 0.2 : 0.1
        const straddle = side === 'L' ? -0.2 : 0.2
        const footX = x + Math.cos(rot + Math.PI / 2) * straddle + (Math.random() * 2 - 1) * randomize
        const footZ = z - Math.sin(rot + Math.PI / 2) * straddle + (Math.random() * 2 - 1) * randomize
        let cavern: TerrainStep['cavern']
        let soilHeight: number | undefined
        if (indoor) {
            const tileX = Math.round(footX)
            const tileZ = Math.round(footZ)
            const tile = map[tileX]?.[tileZ]
            const terrain = TerrainManager.cavernTerrain
            if (!tile || !terrain?.isCurrent(MyPlayer.worldId) || BuildingManager.hasFloorAtTile(tileX, tileZ)
                || StaticsManager.getWalkableHeightAtPoint(footX, footZ) > 0) return false
            soilHeight = terrain.sampleWalkSurface(footX, footZ)
            if (soilHeight === undefined || Math.abs(soilHeight - yPos) > 0.26) return false
            cavern = cavernTerrainForType(tile.type)?.biome ?? 0
            const {footDust} = cavernBiomes[cavern]
            const dusty = canKickDust && footDust > 0
            if (dusty) {
                this.kickUpCavernDust(footX, soilHeight, footZ, rot, footDust, inCombat || MyPlayer.myChar.getMoveType() === 'R')
            }
            if (!canLeaveSoilStep) return dusty
        } else if (canLeaveSoilStep) {
            soilHeight = this.getSoilStepHeight(map, footX, footZ, yPos)
        }
        // Movement follows the highest tile under the character's collision box.
        // Anchor the impression to the terrain under the individual foot.
        const soil = soilHeight !== undefined
        if (!soil && !snow) return false
        const mark: TerrainStep = {
            pos: new Vector3(footX, (soilHeight ?? yPos) + 0.01, footZ),
            rot: -randomize + Math.random() * randomize * 2 + rot + Math.PI / 2,
            creationTime: time,
            deadTime: time + (cavern === 2 ? 14500 : soil ? 20000 : own ? 300000 : 60000),
            soil,
            cavern
        }
        if (soil) {
            const priority = own || isPartyTarget(object)
            if (this.soilStepMarks.length >= MAX_SOIL_STEPS) {
                const index = this.soilStepMarks.findIndex(step => !step.priority || step.deadTime <= time)
                if (index < 0 && !priority) return false
                this.soilStepMarks.splice(Math.max(0, index), 1)
            }
            this.soilStepMarks.push({...mark, priority})
        } else {
            const steps = own ? this.myStepMarks : this.otherStepMarks
            const limit = own ? this.maxOwnMarks : this.maxOtherMarks
            if (steps.length >= limit) steps.splice(0, steps.length - limit + 1)
            steps.push(mark)
        }
        this.dirty = true
        return true
    },

    addBodyImpact(x: number, y: number, z: number, size: number) {
        const tx = Math.round(x), tz = Math.round(z)
        const tile = WorldDataManager.getBlockMap()[tx]?.[tz]
        if (!this.scene || !tile || tile.deepWater || tile.shallowWater || BuildingManager.hasFloorAtTile(tx, tz)
            || StaticsManager.getWalkableHeightAtPoint(x, z) > 0) return

        if (Lights.indoor) {
            const height = TerrainManager.currentCavern?.sampleWalkSurface(x, z)
            const terrain = cavernTerrainForType(tile.type)
            if (height === undefined || Math.abs(height - y) > 0.26 || (terrain && terrain.kind !== 'floor')) return
            const biome = terrain?.biome ?? 0
            const amount = cavernBiomes[biome].footDust
            if (amount > 0) {
                this.bodyDust ??= new BodyImpactDust(this.scene, false)
                this.bodyDust.emit(x, height, z, size, amount)
            }
            return {height, color: cavernColors[biome]}
        }

        const height = TerrainManager.outdoorTerrain?.sampleSurface(x, z) ?? tile.totalHeight
        if (Math.abs(height - y) > 0.26 || tile.stonePath || tile.beigeStonePath) return
        if (WorldRenderer.getSnowSurfaceHeight(tx, tz) !== undefined) {
            this.bodySnow ??= new BodyImpactDust(this.scene, true)
            this.bodySnow.emit(x, height, z, size, 1)
            return {height, color: snowColor}
        }
        switch (tile.type) {
            case TerrainEnum1.TERRAIN_DIRT.index: return {height, color: dirtColor}
            case TerrainEnum1.TERRAIN_MUDDY_DIRT.index: return {height, color: mudColor}
            case TerrainEnum1.TERRAIN_GRASS.index: return {height, color: grassColor}
            case TerrainEnum1.TERRAIN_GRASS_WINTER.index: return {height, color: winterGrassColor}
            case TerrainEnum1.TERRAIN_ROCK.index: return {height, color: rockColor}
        }
    },

    kickUpCavernDust(x: number, y: number, z: number, rotation: number, amount: number, vigorous: boolean) {
        if (!this.scene) return
        const dust = this.cavernDust ??= createCavernDust(this.scene)
        const trail = vigorous ? 0.86 : 0.60
        const xBack = -Math.cos(rotation) * trail
        const zBack = Math.sin(rotation) * trail
        const emitter = dust.emitter as Vector3
        emitter.set(x + xBack * 0.27, y + 0.12, z + zBack * 0.27)
        dust.direction1.set(xBack - 0.34, 0.29, zBack - 0.34)
        dust.direction2.set(xBack + 0.34, vigorous ? 0.67 : 0.52, zBack + 0.34)
        const detailFactor = Settings.isDetalLevelHigh() ? 1 : Settings.isDetalLevelLow() ? 0.50 : 0.78
        const count = (vigorous ? 6 : 4) * amount * detailFactor
        dust.manualEmitCount += Math.max(1, Math.round(count + Math.random() - 0.5))
    },

    update(time: number) {
        if (Settings.isDetalLevelLow()) return
        const ownChanged = this.pruneMarks(this.myStepMarks, time, this.maxOwnMarks)
        const otherChanged = this.pruneMarks(this.otherStepMarks, time, this.maxOtherMarks)
        const soilChanged = this.pruneMarks(this.soilStepMarks, time, MAX_SOIL_STEPS)
        if (this.dirty || ownChanged || otherChanged || soilChanged) {
            this.field?.update(this.myStepMarks, this.otherStepMarks, this.soilStepMarks)
            this.dirty = false
        }
    },

    clearWorld() {
        this.myStepMarks = []
        this.otherStepMarks = []
        this.soilStepMarks = []
        this.dirty = false
        this.bodyDust?.clear()
        this.bodySnow?.clear()
        if (this.cavernDust) {
            this.cavernDust.manualEmitCount = 0
            this.cavernDust.reset()
        }
        localStorage.removeItem('myStepMarks')
        localStorage.removeItem('otherStepMarks')
        this.field?.update(this.myStepMarks, this.otherStepMarks, this.soilStepMarks)
    },

    pruneMarks(marks: TerrainStep[], time: number, limit: number): boolean {
        let changed = false
        for (let index = marks.length - 1; index >= 0; index--) {
            if (time >= marks[index].deadTime) {
                marks.splice(index, 1)
                changed = true
            }
        }
        if (marks.length > limit) {
            marks.splice(0, marks.length - limit)
            changed = true
        }
        return changed
    },

    updateInLocalStorage() {
        const stepMarksData = this.myStepMarks.map(mark => ({
            pos: { x: mark.pos.x, y: mark.pos.y, z: mark.pos.z },
            rot: mark.rot,
            creationTime: mark.creationTime,
            deadTime: mark.deadTime
        }))
        localStorage.setItem('myStepMarks', JSON.stringify(stepMarksData))

        const otherStepMarksData = this.otherStepMarks.map(mark => ({
            pos: { x: mark.pos.x, y: mark.pos.y, z: mark.pos.z },
            rot: mark.rot,
            creationTime: mark.creationTime,
            deadTime: mark.deadTime
        }))
        localStorage.setItem('otherStepMarks', JSON.stringify(otherStepMarksData))
    },

    loadFromLocalStorage() {
        this.myStepMarks = this.loadMarks('myStepMarks')
        this.otherStepMarks = this.loadMarks('otherStepMarks')
        this.dirty = true
    },

    loadMarks(key: string): TerrainStep[] {
        const stored = localStorage.getItem(key)
        if (!stored) return []
        const marks: Omit<TerrainStep, 'soil'>[] = JSON.parse(stored)
        return marks.slice(-MAX_STEP_MARKS).map(({pos, rot, creationTime, deadTime}) => ({
            pos: new Vector3(pos.x, pos.y, pos.z), rot, creationTime, deadTime, soil: false
        }))
    },
}
