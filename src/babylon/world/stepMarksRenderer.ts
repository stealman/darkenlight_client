import { Color4, Engine, ParticleSystem, Scene, Texture, Vector3 } from '@babylonjs/core'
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
import { StaticsManager } from './statics/staticsManager'
import { TerrainManager } from './terrainManager'
import { TERRAIN_STEP_HEIGHT } from './terrainRoofShape'
import { MAX_SOIL_STEPS, MAX_STEP_MARKS, TerrainStepField } from './terrainStepField'
import type { TerrainStep } from './terrainStepField'

function createCavernDust(scene: Scene) {
    const dust = new ParticleSystem('cavernFootDust', 56, scene)
    dust.particleTexture = new Texture('/images/gfx/dust.png', scene)
    dust.emitter = new Vector3()
    dust.emitRate = 0
    dust.manualEmitCount = 0
    dust.updateSpeed = 1 / 60
    dust.minEmitBox.set(-0.09, 0, -0.07)
    dust.maxEmitBox.set(0.09, 0.035, 0.07)
    dust.minLifeTime = 0.27
    dust.maxLifeTime = 0.52
    dust.minEmitPower = 0.36
    dust.maxEmitPower = 0.76
    dust.minInitialRotation = -Math.PI
    dust.maxInitialRotation = Math.PI
    dust.minAngularSpeed = -1.1
    dust.maxAngularSpeed = 1.1
    dust.colorDead = new Color4(0.53, 0.46, 0.37, 0)
    dust.addSizeGradient(0, 0.11, 0.18)
    dust.addSizeGradient(1, 0.27, 0.43)
    dust.addDragGradient(0, 0)
    dust.addDragGradient(1, 0.17)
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
        if (Settings.isDetalLevelLow()) return false
        const own = object === MyPlayer.myChar
        const map = WorldDataManager.getBlockMap()
        const {x, z} = object.pos
        const indoor = Lights.indoor
        const block = indoor ? undefined : map[Math.floor(x)]?.[Math.floor(z)]
        const snow = block?.snowed && !block.shallowWater && !block.deepWater
        const canLeaveSoilStep = visible && !!this.field
        if (!snow && !canLeaveSoilStep) return false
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
            if (own && footDust > 0) {
                this.kickUpCavernDust(footX, soilHeight, footZ, rot, footDust, inCombat || MyPlayer.myChar.getMoveType() === 'R')
            }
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

    kickUpCavernDust(x: number, y: number, z: number, rotation: number, amount: number, vigorous: boolean) {
        if (!this.scene) return
        const dust = this.cavernDust ??= createCavernDust(this.scene)
        const trail = vigorous ? 0.45 : 0.27
        const xBack = -Math.cos(rotation) * trail
        const zBack = Math.sin(rotation) * trail
        const emitter = dust.emitter as Vector3
        emitter.set(x, y + 0.045, z)
        dust.direction1.set(xBack - 0.34, 0.20, zBack - 0.34)
        dust.direction2.set(xBack + 0.34, vigorous ? 0.71 : 0.42, zBack + 0.34)
        const opacity = (vigorous ? 0.32 : 0.24) * (0.54 + 0.46 * amount)
        dust.color1.set(0.56, 0.49, 0.39, opacity)
        dust.color2.set(0.67, 0.60, 0.49, opacity * 0.72)
        const count = (vigorous ? 7 : 3) * amount * (Settings.isDetalLevelHigh() ? 1 : 0.68)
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
