import { Color3, Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { MaterialEnum1 } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { WorldDataManager } from '@/data/worldDataManager'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { isSnowRoof } from '@/babylon/world/terrainRoofShape'
import { TerrainManager } from '@/babylon/world/terrainManager'
import { CAVERN_ENTRANCE_RECESSED_FRONT_DEPTH } from '@/babylon/world/cavernEntrances'
import { RuinMasonry } from './ruins'
import { hitsPassage, type CavernPassage } from '@game/world/statics/cavernPassage'
import { cryptRearRow, ruinFinish, type RuinFinish } from '@game/world/statics/ruins'
import { FenceMasonry, MasonryBatch } from '../../masonryBatch'
import { StoneBatch, STONE_SHAPE_COUNT } from '@/babylon/world/stoneBatch'
import { BaseStaticObject } from '@/babylon/world/statics/objects/baseStaticObject'
import { createOrientedStaticVariation, createStaticVariation } from '@/babylon/world/statics/staticVariation'
import { TaperedBlockBatch } from '@/babylon/world/taperedBlockBatch'
import { createHorizontalWoodMatrix, createWoodShape, MAX_PALISADE_WOOD_TWIST, type WoodPiece } from '../staticWoodShape'
import { getBeamWoodJoin, getBraceWoodJoin } from '../palisadeWoodJoin'
import { getWoodBearingFaces } from '../woodPileSupport'
import { Settings } from '@/settings/settings'
import { MyPlayer } from '@/data/myPlayer'
import { getStaticLightIntensityLevelFactor, getStaticLightLevel, getStaticLightRangeLevelFactor, type StaticLightMetadata } from '@/babylon/scene/lighting/lightConfig'

export class Wall2 extends BaseStaticObject {
    constructor(type: number, position: Vector3, rotation: number, material: Vector2) {
        super(type, position, rotation, material, null)
    }

    render() {
        const {x, y, z} = this.renderPosition
        WorldRenderer.addWeatheredBlock(Matrix.Translation(x, y + 1, z), this.material, this.position, 0.83)
        WorldRenderer.block1!.matrices.push(Matrix.Translation(x, y + 2, z))
        WorldRenderer.block1!.uvData.push(this.material)
    }
}

export type PalisadeOrientation = 'X' | 'Z'

export interface PalisadeMetadata {
    orientation?: PalisadeOrientation
}

export interface PalisadeDirection {
    x: number
    z: number
}

interface PalisadeRenderProfile {
    beamCount: number
    beamGap: number
    edgeGap: number
    maxBeamHeight: number
    beamHeightVariation: number
    beamDepth: number
    maxDepthOffset: number
    maxWidthVariation: number
    maxDepthVariation: number
    braceHeight: number
    braceDepth: number
    braceFaceOffset: number
    braceCenterHeight: number
    cornerBeamOffsets: number[]
    cornerBraceLength: number
}

type PalisadeBrace = WoodPiece & {heightOffset: number}
type PalisadeBraceDamage = {pick: number} & (
    {kind: 'fallen', yaw: number, offset: number} | {kind: 'tilted', fixedEnd: number, angle: number}
)
const PALISADE_BEAM_CONTACT = {blendGroundLighting: true, damp: 'woodTopAndGroundMoss', suppressDamage: true, patina: true} as const
const PALISADE_BRACE_CONTACT = {snowReach: 0, suppressDamage: true, patina: true} as const

const PALISADE_LARGE_PROFILE: PalisadeRenderProfile = {
    beamCount: 3,
    beamGap: 0.0625,
    edgeGap: 0.03125,
    maxBeamHeight: 2,
    beamHeightVariation: 0.34,
    beamDepth: 0.25,
    maxDepthOffset: 0.025,
    maxWidthVariation: 0.015,
    maxDepthVariation: 0.03,
    braceHeight: 0.1,
    braceDepth: 0.08,
    braceFaceOffset: 0.18,
    braceCenterHeight: 1,
    cornerBeamOffsets: [1 / 3],
    cornerBraceLength: 0.6,
}

const PALISADE_SMALL_PROFILE: PalisadeRenderProfile = {
    beamCount: 5,
    beamGap: 0.0625,
    edgeGap: 0.03125,
    maxBeamHeight: 1.25,
    beamHeightVariation: 0.16,
    beamDepth: 0.18,
    maxDepthOffset: 0.018,
    maxWidthVariation: 0.008,
    maxDepthVariation: 0.019,
    braceHeight: 0.07,
    braceDepth: 0.055,
    braceFaceOffset: 0.12,
    braceCenterHeight: 0.62,
    cornerBeamOffsets: [0.2, 0.4],
    cornerBraceLength: 0.54,
}

export class PalisadeWall2 extends BaseStaticObject {
    private readonly orientation: PalisadeOrientation
    private readonly braceMaterial: Vector2
    private readonly profile: PalisadeRenderProfile
    private readonly straightBeamOffsets: readonly PalisadeDirection[]
    private readonly beams: readonly (WoodPiece & {height: number, depthOffset: number})[]
    private readonly straightBraces: readonly PalisadeBrace[]
    private readonly cornerBraces: readonly PalisadeBrace[]
    private readonly braceDamage: PalisadeBraceDamage | null
    private cornerDirections: [PalisadeDirection, PalisadeDirection] | null = null

    private static readonly MAX_LEAN = Math.PI / 90
    private static readonly BRACE_LENGTH = 0.95
    private static readonly MAX_BRACE_HEIGHT_OFFSET = 0.06
    private static readonly MAX_BRACE_ANGLE = Math.PI / 22
    private static readonly MAX_BRACE_SKEW = Math.PI / 70

    constructor(type: number, position: Vector3, material: Vector2, braceMaterial: Vector2, metadata?: PalisadeMetadata) {
        super(type, position, 0, material, TaperedBlockBatch.prefab)
        this.braceMaterial = braceMaterial
        this.profile = type === 204 ? PALISADE_SMALL_PROFILE : PALISADE_LARGE_PROFILE
        const beamWidth = (
            1
            - 2 * this.profile.edgeGap
            - (this.profile.beamCount - 1) * this.profile.beamGap
        ) / this.profile.beamCount
        this.orientation = metadata?.orientation === 'X' ? 'X' : 'Z'
        this.status = {orientation: this.orientation}
        const variation = createOrientedStaticVariation(MyPlayer.worldId, position, this.orientation)
        const woodVariation = createStaticVariation(MyPlayer.worldId, position, type)
        const pick = woodVariation.unit(0, 61)
        if (woodVariation.unit(0, 60) >= 1 / 3) {
            this.braceDamage = null
        } else if (woodVariation.unit(0, 62) < 0.5) {
            this.braceDamage = {pick, kind: 'fallen', yaw: woodVariation.signed(0, 63) * Math.PI / 12,
                offset: 0.12 + woodVariation.unit(0, 64) * 0.05}
        } else {
            this.braceDamage = {pick, kind: 'tilted', fixedEnd: woodVariation.unit(0, 63) < 0.5 ? -1 : 1,
                angle: (16 + woodVariation.unit(0, 64) * 12) * Math.PI / 180}
        }
        const alongX = this.orientation === 'X'
        this.straightBeamOffsets = Array.from({length: this.profile.beamCount}, (_, index) => {
            const offset = -0.5 + this.profile.edgeGap + beamWidth / 2 + index * (beamWidth + this.profile.beamGap)
            return {x: alongX ? offset : 0, z: alongX ? 0 : offset}
        })
        const beamCount = Math.max(this.straightBeamOffsets.length, this.profile.cornerBeamOffsets.length * 2 + 1)
        this.beams = Array.from({length: beamCount}, (_, index) => {
            const height = this.profile.maxBeamHeight - variation.unit(index, 2) * this.profile.beamHeightVariation
            const matrix = Matrix.Scaling(
                beamWidth + variation.signed(index, 6) * this.profile.maxWidthVariation,
                height,
                this.profile.beamDepth + variation.signed(index, 7) * this.profile.maxDepthVariation,
            ).multiply(Matrix.RotationY(variation.signed(index, 3) * MAX_PALISADE_WOOD_TWIST))
                .multiply(Matrix.RotationYawPitchRoll(
                    alongX ? 0 : Math.PI / 2,
                    variation.signed(index, 4) * PalisadeWall2.MAX_LEAN,
                    variation.signed(index, 5) * PalisadeWall2.MAX_LEAN,
                ))
            return {matrix, shape: createWoodShape(woodVariation, index), height,
                depthOffset: variation.signed(index, 1) * this.profile.maxDepthOffset}
        })
        const makeBraces = (count: number, length: number, channel: number, firstPart: number) =>
            Array.from({length: count}, (_, index): PalisadeBrace => ({
                heightOffset: variation.signed(index, channel) * PalisadeWall2.MAX_BRACE_HEIGHT_OFFSET,
                shape: createWoodShape(woodVariation, firstPart + index),
                matrix: createHorizontalWoodMatrix(length, this.profile.braceDepth, this.profile.braceHeight, true,
                    variation.signed(index, channel + 2) * MAX_PALISADE_WOOD_TWIST)
                    .multiply(Matrix.RotationYawPitchRoll(
                        variation.signed(index, channel + 3) * PalisadeWall2.MAX_BRACE_SKEW,
                        0,
                        variation.signed(index, channel + 1) * PalisadeWall2.MAX_BRACE_ANGLE,
                    )),
            }))
        this.straightBraces = makeBraces(2, PalisadeWall2.BRACE_LENGTH, 100, beamCount)
        this.cornerBraces = makeBraces(4, this.profile.cornerBraceLength, 120, beamCount + 2)
    }

    render() {
        const braces = Settings.isDetalLevelHigh() ? [] as Matrix[] : undefined
        if (this.cornerDirections) this.renderCornerBraces(this.cornerDirections, braces)
        else this.renderStraightBraces(braces)

        const beamOffsets = this.getBeamOffsets()
        for (let i = 0; i < beamOffsets.length; i++) {
            const {depthOffset, height, matrix, shape} = this.beams[i]
            const x = this.renderPosition.x + beamOffsets[i].x
                + (this.cornerDirections || this.orientation === 'Z' ? depthOffset : 0)
            const z = this.renderPosition.z + beamOffsets[i].z
                + (this.cornerDirections || this.orientation === 'X' ? depthOffset : 0)
            const placed = matrix.clone().setTranslationFromFloats(x, this.renderPosition.y + height / 2 + 0.5, z)
            TaperedBlockBatch.add(placed, this.material, shape,
                braces ? {...PALISADE_BEAM_CONTACT, join: getBeamWoodJoin(placed, braces)} : PALISADE_BEAM_CONTACT)
        }
    }

    getOrientation(): PalisadeOrientation {
        return this.orientation
    }

    setCornerDirections(directions: [PalisadeDirection, PalisadeDirection] | null) {
        this.cornerDirections = directions
    }

    private getBeamOffsets(): readonly PalisadeDirection[] {
        if (this.cornerDirections) {
            return [
                ...this.profile.cornerBeamOffsets.slice().reverse().map((offset) => ({
                    x: this.cornerDirections![0].x * offset,
                    z: this.cornerDirections![0].z * offset,
                })),
                {x: 0, z: 0},
                ...this.profile.cornerBeamOffsets.map((offset) => ({
                    x: this.cornerDirections![1].x * offset,
                    z: this.cornerDirections![1].z * offset,
                })),
            ]
        }

        return this.straightBeamOffsets
    }

    private renderStraightBraces(braces?: Matrix[]) {
        const turn = Matrix.RotationY(this.orientation === 'Z' ? Math.PI / 2 : 0)
        const damagedSide = this.braceDamage ? Math.floor(this.braceDamage.pick * this.straightBraces.length) : -1
        for (let sideIndex = 0; sideIndex < this.straightBraces.length; sideIndex++) {
            const side = sideIndex === 0 ? -1 : 1
            const {heightOffset, matrix, shape} = this.straightBraces[sideIndex]
            const x = this.renderPosition.x
                + (this.orientation === 'Z' ? side * this.profile.braceFaceOffset : 0)
            const z = this.renderPosition.z
                + (this.orientation === 'X' ? side * this.profile.braceFaceOffset : 0)
            const y = this.renderPosition.y
                + this.profile.braceCenterHeight
                + heightOffset
                + 0.5

            this.renderBrace(matrix.multiply(turn).setTranslationFromFloats(x, y, z), shape,
                this.orientation === 'Z' ? -side : 0, this.orientation === 'X' ? -side : 0,
                sideIndex === damagedSide ? this.braceDamage : null, braces)
        }
    }

    private renderCornerBraces(directions: [PalisadeDirection, PalisadeDirection], braces?: Matrix[]) {
        const damagedIndex = this.braceDamage ? Math.floor(this.braceDamage.pick * this.cornerBraces.length) : -1
        for (let armIndex = 0; armIndex < directions.length; armIndex++) {
            const direction = directions[armIndex]
            const cornerBeamOffset = this.profile.cornerBeamOffsets[this.profile.cornerBeamOffsets.length - 1]
            const turn = Matrix.RotationY(Math.atan2(direction.z, direction.x))
            const normalX = -direction.z
            const normalZ = direction.x
            const otherArm = directions[1 - armIndex]
            // A loose brace falls outside the corner, clear of the other arm's posts.
            const damagedSide = this.braceDamage?.kind === 'fallen'
                ? Number(normalX * otherArm.x + normalZ * otherArm.z < 0)
                : damagedIndex % 2
            for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
                const side = sideIndex === 0 ? -1 : 1
                const {heightOffset, matrix, shape} = this.cornerBraces[armIndex * 2 + sideIndex]
                const x = this.renderPosition.x
                    + direction.x * cornerBeamOffset / 2
                    + normalX * side * this.profile.braceFaceOffset
                const z = this.renderPosition.z
                    + direction.z * cornerBeamOffset / 2
                    + normalZ * side * this.profile.braceFaceOffset
                const y = this.renderPosition.y
                    + this.profile.braceCenterHeight
                    + heightOffset
                    + 0.5

                this.renderBrace(matrix.multiply(turn).setTranslationFromFloats(x, y, z), shape,
                    -normalX * side, -normalZ * side,
                    armIndex === Math.floor(damagedIndex / 2) && sideIndex === damagedSide ? this.braceDamage : null,
                    braces)
            }
        }
    }

    private renderBrace(matrix: Matrix, shape: WoodPiece['shape'], towardX: number, towardZ: number,
        damage: PalisadeBraceDamage | null, braces?: Matrix[]) {
        let placed = matrix
        if (damage) {
            const m = matrix.m
            // Local Y follows the brace. Rotate about its horizontal perpendicular without changing its twist.
            const axis = new Vector3(-m[6], 0, m[4])
            const currentAngle = Math.atan2(m[5], Math.hypot(m[4], m[6]))
            if (damage.kind === 'fallen') {
                placed = matrix.multiply(Matrix.RotationAxis(axis, -currentAngle))
                    .multiply(Matrix.RotationY(damage.yaw)).setTranslationFromFloats(0, 0, 0)
                const {lowestY} = getWoodBearingFaces(placed, shape, true)
                const groundClearance = 0.05
                placed.setTranslationFromFloats(m[12] - towardX * damage.offset,
                    this.renderPosition.y + 0.5 - lowestY + groundClearance, m[14] - towardZ * damage.offset)
            } else {
                placed = matrix.multiply(Matrix.RotationAxis(axis, damage.fixedEnd * damage.angle - currentAngle))
                const pivot = damage.fixedEnd * 0.4
                const p = placed.m
                // Hold the brace near the fixed end while the loose end drops.
                placed.setTranslationFromFloats(m[12] + pivot * (m[4] - p[4]),
                    m[13] + pivot * (m[5] - p[5]), m[14] + pivot * (m[6] - p[6]))
            }
        }
        if (damage?.kind !== 'fallen') braces?.push(placed)
        const options = braces
            ? {...PALISADE_BRACE_CONTACT, join: getBraceWoodJoin(placed, towardX, towardZ)}
            : PALISADE_BRACE_CONTACT
        TaperedBlockBatch.add(placed, this.braceMaterial, shape,
            damage?.kind === 'fallen' ? {...options, anchor: this.position} : options)
    }

    isObjectInCollision(tgtX: number, tgtZ: number, size: number): boolean {
        const moverHalf = size / 2
        const toleranceX = !this.cornerDirections && this.orientation === 'X' ? 0 : this.getCollisionTolerance()
        const toleranceZ = !this.cornerDirections && this.orientation === 'Z' ? 0 : this.getCollisionTolerance()
        return tgtX - moverHalf < this.position.x + 0.5 - toleranceX
            && tgtX + moverHalf > this.position.x - 0.5 + toleranceX
            && tgtZ - moverHalf < this.position.z + 0.5 - toleranceZ
            && tgtZ + moverHalf > this.position.z - 0.5 + toleranceZ
    }
}

export class Wall3 extends BaseStaticObject {
    constructor(type: number, position: Vector3, rotation: number, material: Vector2) {
        super(type, position, rotation, material, null)
    }

    render() {
        const {x, y, z} = this.renderPosition
        WorldRenderer.addWeatheredBlock(Matrix.Translation(x, y + 1, z), this.material, this.position, 0.83)
        for (let i = 2; i <= 3; i++) {
            WorldRenderer.block1!.matrices.push(Matrix.Translation(x, y + i, z))
            WorldRenderer.block1!.uvData.push(this.material)
        }
    }
}

export type StoneEntranceFacing = '-X' | '+X' | '-Z' | '+Z'

export interface StoneEntranceMetadata extends StaticLightMetadata, RuinFinish {
    crypt?: boolean
    passage?: CavernPassage
    facing?: StoneEntranceFacing
    destinationWorldId?: number
    destinationX?: number
    destinationZ?: number
}

const ICE_ASCENT_LIGHT = new Color3(0.47, 0.79, 1)
const PASSAGE_LIGHT = new Color3(0.86, 0.83, 0.76)
const PORTAL_LIGHT_COLOR = new Color3(0.65, 0.16, 1)
const PORTAL_LIGHT_HEIGHT = 1
const PORTAL_LIGHT_DEPTH = -0.45

export class StoneEntrance extends BaseStaticObject {
    declare status: StoneEntranceMetadata
    readonly facing: StoneEntranceFacing
    private readonly portalLightPosition = new Vector3()
    private readonly portalLightDirection = new Vector3()
    private readonly lightIntensity: number
    private readonly lightRange: number
    private deleteBounceOffset = 0
    private rockStart = 0
    private readonly crypt?: RuinMasonry

    constructor(type: number, position: Vector3, metadata?: StoneEntranceMetadata) {
        super(type, position, 0, MaterialEnum1.TERRAIN_ROCK.uv, null)
        this.facing = metadata?.facing === '-X' || metadata?.facing === '+X' || metadata?.facing === '-Z' || metadata?.facing === '+Z'
            ? metadata.facing
            : '+Z'
        this.lightIntensity = getStaticLightLevel(metadata?.lightIntensity)
        this.lightRange = getStaticLightLevel(metadata?.lightRange)
        this.status = {
            facing: this.facing,
            passage: metadata?.passage,
            ...(metadata?.crypt && {crypt: true, ...ruinFinish(metadata)}),
            destinationWorldId: metadata?.destinationWorldId,
            destinationX: metadata?.destinationX,
            destinationZ: metadata?.destinationZ,
            lightIntensity: this.lightIntensity,
            lightRange: this.lightRange,
        }
        this.renderPosition.set(position.x - 0.5 + this.getSizeX() / 2, position.y, position.z - 0.5 + this.getSizeZ() / 2)
        if (metadata?.crypt && !Lights.indoor) {
            this.crypt = new RuinMasonry('crypt',position,this.status)
            this.prefab = MasonryBatch.prefab
            this.secondaryPrefab = FenceMasonry.prefab ?? undefined
        }
    }

    getSizeX() { return this.status?.passage ? 4 : super.getSizeX() }
    getSizeZ() { return this.status?.passage ? 4 : super.getSizeZ() }

    render() {
        if (this.crypt) this.crypt.render(this.renderPosition,this.position)
        else if (!Lights.indoor) this.renderArch()
        this.registerLight()
    }

    onVisible() {
        this.registerLight()
    }

    onHidden() {
        this.dispose()
    }

    dispose() {
        Lights.unregisterStaticLight(this.getLightId())
    }

    private getLightId(): string {
        return `stone_entrance_${this.position.x}_${this.position.z}`
    }

    private registerLight() {
        const cavernEntrance = Lights.indoor ? TerrainManager.cavernTerrain?.getEntrance(this.position.x, this.position.z) : undefined
        const passage = this.status.passage
        const iceAscent = passage === 'up' && cavernEntrance?.biome === 2
        this.updatePortalLightTransform(Lights.indoor ? cavernEntrance?.approachSign ?? 1 : -1, cavernEntrance?.y)
        Lights.registerStaticLight(this.getLightId(), this.portalLightPosition, {
            color: iceAscent ? ICE_ASCENT_LIGHT : passage ? PASSAGE_LIGHT : PORTAL_LIGHT_COLOR,
            height: 0,
            intensity: (passage === 'up' ? 5 : 3.6) * getStaticLightIntensityLevelFactor(this.lightIntensity),
            range: this.getLightVisibilityRadius(),
            pulse: !passage,
            direction: passage ? undefined : this.portalLightDirection,
            // Let the cosine falloff reach zero before the cone cuts across the wall.
            angle: passage ? Math.PI : Math.PI * 0.72,
            priority: 1,
            outdoorRangeFactor: 1,
            castsShadows: false,
        })
    }

    setLightVisible(visible: boolean) {
        if (visible) this.registerLight()
        else Lights.unregisterStaticLight(this.getLightId())
    }

    getLightVisibilityRadius(): number {
        return (this.status.passage ? 5.5 : 8) * getStaticLightRangeLevelFactor(this.lightRange)
    }

    private updatePortalLightTransform(approachDirection: number, floor?: number) {
        const facingX = this.facing === '+X' ? 1 : this.facing === '-X' ? -1 : 0
        const facingZ = this.facing === '+Z' ? 1 : this.facing === '-Z' ? -1 : 0
        const approachX = facingX * approachDirection
        const approachZ = facingZ * approachDirection
        const passage = this.status.passage
        const depth = passage === 'down' ? .12 : passage === 'up' ? -.38 : this.crypt ? -.16 : PORTAL_LIGHT_DEPTH
        const height = passage ? 3.5 : PORTAL_LIGHT_HEIGHT
        this.portalLightPosition.set(
            this.renderPosition.x + approachX * depth,
            (passage ? floor ?? this.renderPosition.y : this.renderPosition.y) + height + this.deleteBounceOffset,
            this.renderPosition.z + approachZ * depth,
        )
        this.portalLightDirection.set(approachX, Lights.indoor ? -1.5 : -0.35, approachZ).normalize()
    }

    protected onDeleteBounceOffset(offset: number) {
        this.deleteBounceOffset = offset
        this.portalLightPosition.y = this.renderPosition.y + PORTAL_LIGHT_HEIGHT + offset
    }

    private renderArch() {
        const map = WorldDataManager.getBlockMap()
        this.rockStart = StoneBatch.prefab!.matrices.length
        if (!map[Math.floor(this.position.x)]?.[Math.floor(this.position.z)]?.type) return
        const turn = this.facing === '+Z' ? 0 : this.facing === '-Z' ? Math.PI
            : this.facing === '+X' ? Math.PI / 2 : -Math.PI / 2
        const orientation = Matrix.RotationY(turn)
        const cos = Math.cos(turn), sin = Math.sin(turn)
        const variation = createStaticVariation(MyPlayer.worldId, this.position, this.type)
        const {x: cx, y, z: cz} = this.renderPosition
        const snowy = this.hasSnowInFootprint(map)
        let part = 0
        const stone = (side: number, depth: number, bottom: number, width: number, height: number,
            thickness: number, pitch: number, cap = false) => {
            const x = cx + side * cos + depth * sin
            const z = cz - side * sin + depth * cos
            const tile = map[Math.round(x)]?.[Math.round(z)]
            const terrain = tile?.type
                ? TerrainManager.outdoorTerrain?.sampleSurface(x, z) ?? tile.totalHeight : undefined
            const ground = terrain == null ? y : Math.min(y + 0.55, terrain)
            const shape = (part + 2) % STONE_SHAPE_COUNT
            const yaw = variation.signed(part++, 1) * 0.43
            const matrix = Matrix.Scaling(width, height, thickness)
                .multiply(Matrix.RotationY(yaw)).multiply(Matrix.RotationZ(pitch)).multiply(orientation)
                .setTranslationFromFloats(x, (bottom === 0 ? ground : y) + bottom, z)
            StoneBatch.add(matrix, shape, this.material,
                snowy && bottom === 0 ? terrain : undefined, false, snowy && cap)
        }

        for (const depth of [-0.46, 0.54]) {
            for (const side of [-1, 1]) {
                stone(side * 1.44, depth, 0, 1.17, 1.72, 1.30, side * -0.13)
                stone(side * 1.5, depth + 0.1, 0.97, 1.15, 1.58, 1.08, side * 0.12, true)
                stone(side * 0.94, depth, 1.97, 1.48, 0.85, 1.25, side * -0.13, true)
            }
        }
        stone(-0.11, -0.33, 2.14, 1.95, 0.88, 1.25, -0.06, true)
        stone(0.21, 0.76, 2.18, 1.90, 1.03, 1.49, 0.11, true)
        // The rear shoulders merge with the nearby slope. The passage stays clear between them.
        for (const side of [-1, 1]) {
            const x = cx + side * 1.62 * cos + 1.22 * sin
            const z = cz - side * 1.62 * sin + 1.22 * cos
            const terrain = map[Math.round(x)]?.[Math.round(z)]
            if (terrain?.type && terrain.height > y + 0.35) {
                stone(side * 1.62, 1.22, 0.67, 1.42, Math.min(2.9, terrain.height - y + 0.4),
                    1.62, side * 0.14, true)
            }
        }
    }

    protected captureAdditionalRenderMatrices() {
        if (!Lights.indoor && !this.crypt) this.captureMatrixHeights(StoneBatch.prefab, this.rockStart)
    }

    private hasSnowInFootprint(map: ReturnType<typeof WorldDataManager.getBlockMap>) {
        const tileX = Math.floor(this.position.x), tileZ = Math.floor(this.position.z)
        const sizeX = this.getSizeX(), sizeZ = this.getSizeZ()
        for (let dx = 0; dx < sizeX; dx++) {
            for (let dz = 0; dz < sizeZ; dz++) {
                const tile = map[tileX + dx]?.[tileZ + dz]
                if (tile && isSnowRoof(tile) && !tile.stonePath && !tile.beigeStonePath) return true
            }
        }
        return false
    }

    isObjectInCollision(tgtX: number, tgtZ: number, size: number): boolean {
        const moverHalf = size / 2
        if (this.status?.passage) return hitsPassage(tgtX - this.position.x, tgtZ - this.position.z, this.facing, moverHalf)
        const entrance = TerrainManager.currentCavern?.getEntrance(this.position.x, this.position.z)
        if (entrance?.rearWallDistance !== undefined) {
            const depth = ((tgtX - entrance.x) * entrance.dx + (tgtZ - entrance.z) * entrance.dz) * entrance.approachSign
            if (depth - moverHalf >= CAVERN_ENTRANCE_RECESSED_FRONT_DEPTH) return false
        }
        const runsAlongX = this.getSizeX() > this.getSizeZ()
        const dx = tgtX - this.position.x, dz = tgtZ - this.position.z
        const width = runsAlongX ? dx : dz
        const depth = runsAlongX ? dz : dx
        const reach = moverHalf + .5
        if (width <= -reach || width >= 3 + reach || depth <= -reach || depth >= 1 + reach) return false
        return width < reach || width > 3 - reach
            || (this.status?.crypt === true && Math.abs(depth - cryptRearRow(this.status.facing)) < reach)
    }
}
