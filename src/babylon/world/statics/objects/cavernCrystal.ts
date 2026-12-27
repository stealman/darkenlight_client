import {Color3, Vector2, Vector3} from '@babylonjs/core'
import {CAVERN_CRYSTAL_STATIC_ID, CRYSTAL_DEFAULT_LIGHT_HEIGHT, crystalLight, crystalFace, normalizeCavernCrystal,
    type CavernCrystalMetadata} from '@game/world/statics/cavernCrystal'
import {Lights} from '@/babylon/scene/lights'
import {getStaticLightIntensityLevelFactor, getStaticLightRangeLevelFactor, STATIC_SHADOW_MAP_SIZE} from '@/babylon/scene/lighting/lightConfig'
import {WorldDataManager} from '@/data/worldDataManager'
import {MyPlayer} from '@/data/myPlayer'
import {crystalPulse, crystalRosette, type CrystalBlade} from '../../cavernCrystalGrowth'
import type {CavernCrystalBatch} from '../../cavernCrystalBatch'
import type {CrystalGlow} from '../../cavernCrystalGlow'
import type {CavernWorldRenderer} from '../../cavernWorldRenderer'
import {BaseStaticObject} from './baseStaticObject'

export class CavernCrystal extends BaseStaticObject {
    declare status: ReturnType<typeof normalizeCavernCrystal>
    private readonly id: string
    private readonly color: Color3
    private readonly intensity: number
    private readonly pulse: ReturnType<typeof crystalPulse>
    readonly range: number
    private revision = -1
    private blades: CrystalBlade[] = []
    private glow!: CrystalGlow
    private lightPosition = new Vector3()
    private direction = new Vector3()

    constructor(position: Vector3, metadata?: CavernCrystalMetadata) {
        super(CAVERN_CRYSTAL_STATIC_ID, position, 0, Vector2.Zero(), null)
        this.status = normalizeCavernCrystal(metadata)
        this.id = `cavern_crystal_${position.x}_${position.z}`
        this.pulse = crystalPulse(position.x, position.z, MyPlayer.worldId)
        this.color = Color3.FromHexString(this.status.crystalColor)
        const levels = crystalLight(this.status)
        this.intensity = 2.2 * getStaticLightIntensityLevelFactor(levels.intensity)
        this.range = 9 * getStaticLightRangeLevelFactor(levels.range)
    }

    isBlocking() { return this.status.crystalPlacement === 'floor' }

    submit(batch: CavernCrystalBatch, terrain: CavernWorldRenderer) {
        if (this.revision !== terrain.surfaceRevision) {
            const {x, z} = this.position
            const {crystalPlacement, crystalHeight, crystalSize, crystalLightHeight} = this.status
            const face = crystalFace(WorldDataManager.getBlockMap(), x, z, crystalPlacement)
            const mount = face && terrain.crystalMount(x, z, face, crystalHeight, crystalPlacement)
            if (!mount) {
                this.dispose()
                return
            }
            this.revision = terrain.surfaceRevision
            const {root, normal, floor} = mount
            this.renderPosition.copyFrom(root)
            this.glow = {root, normal, color: this.color, radius: 1.15 + .22 * crystalSize,
                strength: .42 + .18 * this.intensity}
            this.blades = crystalRosette(mount, crystalSize, x, z, MyPlayer.worldId, crystalPlacement, face)
            this.lightPosition.copyFrom(root)
            if (crystalPlacement === 'wall') {
                this.lightPosition.addInPlace(normal.scale(.42 + .075 * crystalSize))
                this.lightPosition.y += .25
            } else {
                this.lightPosition.addInPlaceFromFloats(face.x * .56, 0, face.z * .56)
            }
            if (crystalLightHeight || crystalPlacement !== 'wall') {
                this.lightPosition.y = floor + (crystalLightHeight || CRYSTAL_DEFAULT_LIGHT_HEIGHT)
            }
            const tilt = crystalPlacement === 'wall' ? .85 : .36
            this.direction.set(face.x * tilt, -1, face.z * tilt).normalize()
        }
        batch.add(this.blades, this.glow, this.pulse)
        Lights.registerStaticLight(this.id, this.lightPosition, {
            color: this.color, height: 0, intensity: this.intensity, range: this.range,
            direction: this.direction, pulse: this.pulse, shadowMapSize: STATIC_SHADOW_MAP_SIZE,
        })
    }

    render() {} // Submitted together after cavern surfaces are ready.
    onHidden() { this.dispose() }
    dispose() {
        this.revision = -1
        Lights.unregisterStaticLight(this.id)
    }
}
