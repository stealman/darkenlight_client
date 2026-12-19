import { Matrix, Quaternion, Vector2, Vector3 } from '@babylonjs/core'
import { BuildingManager } from '@/babylon/world/buildings/buildingManager'
import { MasonryWithoutSun } from '@/babylon/world/masonryBatch'
import { StaticSunShadowBoxes } from '../../sunShadowProxyBatch'
import type { ContactShadowFootprint } from '@/babylon/world/terrainContactShadow'
import { DEFAULT_STONE_WALL_PRECISION, DEFAULT_STONE_WALL_WIDTH } from '@/babylon/world/statics/staticsCodebook'
import { createSineStaticVariation, createStaticVariation } from '@/babylon/world/statics/staticVariation'
import { OrientedWall } from '@/babylon/world/statics/objects/orientedWall'
import type { WallDirection, WallMetadata } from '@/babylon/world/statics/objects/orientedWall'
import { WorldDataManager } from '@/data/worldDataManager'
import { Settings } from '@/settings/settings'
import { Lights } from '@/babylon/scene/lights'

export interface StoneWallMetadata extends WallMetadata {
    precision?: number
    damage?: number
    height?: number
    width?: number
}

const ALONG_X = [{x: -1, z: 0}, {x: 1, z: 0}] as const
const ALONG_Z = [{x: 0, z: -1}, {x: 0, z: 1}] as const
const STONE_WALL_EMBED_DEPTH = 0.1
const STONE_WALL_LAYOUT_HEIGHT = 1.4
const STONE_WALL_TAPER_PER_HEIGHT = 0.1
const BOND_JOINT_SHIFT = 0.24

function fitSpan(direction: WallDirection, x: number, z: number, length: number) {
    const yaw = Math.atan2(x * direction.z - z * direction.x, x * direction.x + z * direction.z)
    return {yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), scale: Math.hypot(x, z) / length}
}

type WallSpan = ReturnType<typeof fitSpan>
type WallStone = {
    matrix: Matrix
    part: number
    layer: number
    seed: number
    priority: number
    width: number
    height: number
    depth: number
    alongX: boolean
    wallYaw: number
}

export class StoneWall extends OrientedWall {
    readonly precision: number
    readonly damage: number
    readonly height: number
    readonly width: number
    previewHeightOffset = 0
    private readonly roughness: number
    private segmentX = 0
    private segmentZ = 0
    private straightSpan?: WallSpan
    private cornerSpans?: [WallSpan, WallSpan]
    private previousStraight?: StoneWall
    private nextStraight?: StoneWall

    constructor(type: number, position: Vector3, metadata?: StoneWallMetadata) {
        super(type, position, Vector2.Zero(), MasonryWithoutSun.prefab, metadata)
        const precision = metadata?.precision
        this.precision = typeof precision === 'number' && Number.isFinite(precision)
            ? Math.max(1, Math.min(10, Math.round(precision))) : DEFAULT_STONE_WALL_PRECISION
        const damage = metadata?.damage
        this.damage = typeof damage === 'number' && Number.isFinite(damage)
            ? Math.max(0, Math.min(10, Math.round(damage))) : 1
        const height = metadata?.height
        this.height = typeof height === 'number' && Number.isFinite(height)
            ? Math.max(1, Math.min(8, Math.round(height * 4))) / 4 : 1
        const width = metadata?.width
        this.width = typeof width === 'number' && Number.isFinite(width)
            ? Math.max(2, Math.min(10, Math.round(width * 10))) / 10 : DEFAULT_STONE_WALL_WIDTH
        this.roughness = (10 - this.precision) / 9
        this.status = {orientation: this.orientation, precision: this.precision, damage: this.damage, height: this.height, width: this.width}
    }

    override getCollisionTolerance() {
        return (1 - this.width) * 0.5
    }

    override isObjectInCollision(tgtX: number, tgtZ: number, size: number): boolean {
        if (!this.cornerDirections) return super.isObjectInCollision(tgtX, tgtZ, size)
        const x = tgtX - this.position.x, z = tgtZ - this.position.z
        const moverHalf = size * 0.5
        const halfWidth = this.width * 0.5
        return this.cornerDirections.some(({x: dx, z: dz}) => {
            const along = x * dx + z * dz
            return Math.abs(x * dz - z * dx) < halfWidth + moverHalf
                && along > -halfWidth - moverHalf && along < 0.5 + moverHalf
        })
    }

    private get segmentDirections() {
        return this.cornerDirections ?? (this.orientation === 'X' ? ALONG_X : ALONG_Z)
    }

    updateSegmentLayout(wallsByTile: ReadonlyMap<string, StoneWall>) {
        const [first, second] = this.segmentDirections
        const straightNeighbor = ({x, z}: WallDirection) => {
            const neighbor = wallsByTile.get(`${this.position.x + x};${this.position.z + z}`)
            return !this.cornerDirections && neighbor?.orientation === this.orientation && !neighbor.cornerDirections
                ? neighbor : undefined
        }
        this.previousStraight = straightNeighbor(first)
        this.nextStraight = straightNeighbor(second)
        const a = this.seamPosition(first, wallsByTile)
        const b = this.seamPosition(second, wallsByTile)
        if (this.cornerDirections) {
            const variation = createStaticVariation(0, this.position, this.type)
            const cornerOffset = this.roughness * (0.075 + 0.05 * this.roughness ** 2)
            this.segmentX = variation.signed(0) * cornerOffset
            this.segmentZ = variation.signed(0, 1) * cornerOffset
            this.cornerSpans = [
                fitSpan(first, a.x - this.segmentX, a.z - this.segmentZ, 0.5),
                fitSpan(second, b.x - this.segmentX, b.z - this.segmentZ, 0.5),
            ]
            this.straightSpan = undefined
        } else {
            this.segmentX = (a.x + b.x) * 0.5
            this.segmentZ = (a.z + b.z) * 0.5
            this.straightSpan = fitSpan(second, b.x - a.x, b.z - a.z, 1)
            this.cornerSpans = undefined
        }
    }

    private straightPoint(offset: number) {
        const span = this.straightSpan
        const distance = offset * (span?.scale ?? 1)
        const alongX = this.orientation === 'X'
        return {
            x: this.renderPosition.x + this.segmentX + distance * (alongX ? span?.cos ?? 1 : span?.sin ?? 0),
            z: this.renderPosition.z + this.segmentZ + distance * (alongX ? -(span?.sin ?? 0) : span?.cos ?? 1),
        }
    }

    private canBondWith(neighbor?: StoneWall): neighbor is StoneWall {
        return neighbor !== undefined && neighbor.height === this.height
            && neighbor.previewHeightOffset === this.previewHeightOffset
            && Math.abs(neighbor.renderPosition.y - this.renderPosition.y) < 0.001
    }

    private seamPosition(direction: WallDirection, wallsByTile: ReadonlyMap<string, StoneWall>) {
        const {x, z} = this.position
        const neighbor = wallsByTile.get(`${x + direction.x};${z + direction.z}`)
        const connected = neighbor?.segmentDirections.some(side => side.x === -direction.x && side.z === -direction.z)
        // A shared seam has one offset even when its two segments have different precision.
        const roughness = connected && neighbor ? Math.min(this.roughness, neighbor.roughness) : this.roughness
        const seam = {x: 2 * x + direction.x, z: 2 * z + direction.z}
        const maxOffset = roughness * (0.15 + 0.1 * roughness ** 2)
        const offset = createStaticVariation(0, seam, this.type).signed(0) * maxOffset
        return {x: direction.x * 0.5 + Math.abs(direction.z) * offset,
            z: direction.z * 0.5 + Math.abs(direction.x) * offset}
    }

    private get widthTaper() {
        return (this.height + this.previewHeightOffset) * STONE_WALL_TAPER_PER_HEIGHT
    }

    appendContactShadowFootprints(footprints: ContactShadowFootprint[], height: number) {
        const x = this.renderPosition.x + this.segmentX
        const z = this.renderPosition.z + this.segmentZ
        const halfWidth = this.width * 0.47 * (1 + this.widthTaper)
        const addHalf = ({x: dx, z: dz}: WallDirection, span?: WallSpan) => {
            const cos = span?.cos ?? 1, sin = span?.sin ?? 0
            const axisX = dx * cos + dz * sin, axisZ = dz * cos - dx * sin
            const length = 0.49 * (span?.scale ?? 1)
            const centerX = x + axisX * length * 0.5, centerZ = z + axisZ * length * 0.5
            // Two short footprints follow bends closely without filling in the inside of a corner.
            const halfX = Math.abs(axisX) * length * 0.5 + Math.abs(axisZ) * halfWidth
            const halfZ = Math.abs(axisZ) * length * 0.5 + Math.abs(axisX) * halfWidth
            footprints.push({minX: centerX - halfX, maxX: centerX + halfX,
                minZ: centerZ - halfZ, maxZ: centerZ + halfZ, height, reach: 0.23})
        }
        const [first, second] = this.segmentDirections
        addHalf(first, this.cornerSpans?.[0] ?? this.straightSpan)
        addHalf(second, this.cornerSpans?.[1] ?? this.straightSpan)
    }

    render() {
        const origin = this.renderPosition
        const baseY = origin.y + 0.5 - STONE_WALL_EMBED_DEPTH
        const variation = createSineStaticVariation(this.position.x * 91.7 + this.position.z * 37.3 + 240, 17.1, 47.7)
        const roughness = this.roughness
        const previous = this.canBondWith(this.previousStraight) ? this.previousStraight : undefined
        const next = this.canBondWith(this.nextStraight) ? this.nextStraight : undefined
        const bonded = !!(previous || next)
        const variedHeight = bonded ? this.height : this.height * (1 + variation.signed(0, 11) * roughness * 0.17)
        const heightScale = (variedHeight + this.previewHeightOffset) / STONE_WALL_LAYOUT_HEIGHT
        const wallHeight = this.height + this.previewHeightOffset
        const shortWallScale = Math.min(1, wallHeight)
        const widthScale = this.width / DEFAULT_STONE_WALL_WIDTH
        const widthTaper = this.widthTaper
        const widthScaleAt = (y: number) => widthScale * (1 + widthTaper * (1 - 2 * y / STONE_WALL_LAYOUT_HEIGHT))
        const narrowWallScale = Math.min(1, widthScale)
        const lowDetail = Settings.isDetalLevelLow()
        const extraCourses = wallHeight >= 2 ? 2 : wallHeight >= 1.5 ? 1 : 0
        const baseCourses = lowDetail || Settings.isDetailLevelMedium() ? 2 : 3
        const courseCount = Math.max(1, Math.round((shortWallScale + extraCourses * 0.5) * baseCourses))
        const courseStep = 1.28 / courseCount
        const courseHeight = courseStep - 0.007
        const candidates = this.damage > 1 ? [] as WallStone[] : null
        const layers = MasonryWithoutSun.topWeathering || (candidates && roughness > 0)
            ? Array.from({length: courseCount + 1}, () => [] as number[]) : null
        let firstRevealedLayer = courseCount
        const addStone = (matrix: Matrix, seed: number, layer: number) => {
            const instance = MasonryWithoutSun.add(matrix, this.position, seed, false, roughness, false, layer === courseCount)
            layers?.[layer].push(instance)
        }
        let index = 0
        let damageTier = -1
        let layer = 0
        const scale = new Vector3(), rotation = new Quaternion(), translation = new Vector3()
        const stone = (length: number, height: number, thickness: number, x: number, y: number, z: number,
            alongX: boolean, span?: WallSpan, center?: {x: number, z: number}) => {
            const part = index++
            const sample = (channel: number) => roughness === 0 ? 0 : variation.signed(part, channel) * roughness
            const spanScale = span?.scale ?? 1
            const crown = layer === courseCount
            const width = length * (1 + sample(1) * (crown ? 0.26 : 0.07)) * spanScale
            const blockHeight = height * (1 + sample(2) * 0.19) * heightScale
            const depth = thickness * (1 + sample(3) * (crown ? 0.38 : 0.22))
            const wallYaw = (alongX ? 0 : Math.PI / 2) + (span?.yaw ?? 0)
            const yaw = wallYaw + sample(4) * 0.24 * narrowWallScale
            scale.set(width, blockHeight, depth)
            Quaternion.RotationYawPitchRollToRef(yaw, sample(5) * 0.21 * shortWallScale, sample(6) * 0.24 * shortWallScale, rotation)
            const across = sample(7) * 0.075 * narrowWallScale
            const localX = alongX ? x * spanScale : x + across
            const localZ = alongX ? z + across : z * spanScale
            const worldX = span ? localX * span.cos + localZ * span.sin : localX
            const worldZ = span ? localZ * span.cos - localX * span.sin : localZ
            translation.set((center?.x ?? origin.x + this.segmentX) + worldX,
                baseY + y * heightScale + sample(8) * 0.047 * shortWallScale, (center?.z ?? origin.z + this.segmentZ) + worldZ)
            const matrix = Matrix.Compose(scale, rotation, translation)
            const seed = variation.unit(part)
            if (candidates && damageTier >= 0) {
                candidates.push({matrix, part, layer, seed, priority: damageTier + variation.unit(part, 12),
                    width, height: blockHeight, depth, alongX, wallYaw})
            } else {
                addStone(matrix, seed, layer)
            }
        }
        const alongX = this.orientation === 'X'
        const alongWall = (length: number, height: number, depth: number, offset: number, y: number) =>
            stone(length, height, depth, alongX ? offset : 0, y, alongX ? 0 : offset, alongX, this.straightSpan)
        const straightCourse = (height: number, thickness: number, y: number, gap: number, joint?: number) => {
            const shift = layer % 2 === 1 ? BOND_JOINT_SHIFT : 0
            const left = previous ? -0.5 + shift : -0.49
            const right = next ? 0.5 + shift : 0.49
            const ends = joint === undefined ? [left, right] : [left, joint, right]
            for (let i = 1; i < ends.length; i++) {
                const start = ends[i - 1], end = ends[i]
                const length = end - start
                if (end > 0.5 && next) {
                    // This stone is owned by the tile it starts in. Its far end meets the next tile's first stone.
                    const a = this.straightPoint(start)
                    const b = next.straightPoint(end - 1)
                    const span = fitSpan(this.segmentDirections[1], b.x - a.x, b.z - a.z, length)
                    stone(length - gap, height, thickness * Math.min(1, next.width / this.width), 0, y, 0, alongX, span,
                        {x: (a.x + b.x) / 2, z: (a.z + b.z) / 2})
                } else {
                    alongWall(length - gap, height, thickness, (start + end) / 2, y)
                }
            }
        }
        const cornerLayer = (directions: readonly WallDirection[], centerSize: number, height: number,
            thickness: number, y: number, gap: number) => {
            const center = Math.min(0.98, centerSize * widthScaleAt(y))
            const armLength = 0.49 - center * 0.5
            const coreSize = armLength < 0.06 ? 0.98 : center
            stone(coreSize, height, coreSize, 0, y, 0, true)
            if (armLength < 0.06) return
            const offset = (center + armLength) * 0.5
            for (const [arm, direction] of directions.entries()) {
                stone(armLength - gap, height, thickness, direction.x * offset, y, direction.z * offset,
                    direction.x !== 0, this.cornerSpans?.[arm])
            }
        }
        for (let course = 0; course < courseCount; course++) {
            layer = course
            const coursesAbove = courseCount - course - 1
            damageTier = course > 0 && coursesAbove < (lowDetail ? 1 : 2) ? coursesAbove + 1 : -1
            const y = courseStep * 0.5 + course * courseStep
            const thickness = (0.49 + variation.unit(course + 23) * 0.02) * widthScaleAt(y)
            if (this.cornerDirections) {
                const center = (course % 2 === 0 ? 0.52 : 0.46) + roughness * variation.signed(course, 9) * 0.09
                cornerLayer(this.cornerDirections, center, courseHeight, thickness, y, 0.008)
                continue
            }
            const joint = (course % 2 === 0 ? -0.12 : 0.12)
                + variation.signed(course + 16) * (bonded ? 0.05 : 0.05 + roughness * 0.1)
            straightCourse(courseHeight, thickness, y, 0.008, lowDetail && course % 2 === 0 ? undefined : joint)
        }
        layer = courseCount
        damageTier = 0
        const capY = 1.34
        const capThickness = 0.49 * widthScaleAt(capY)
        if (this.cornerDirections) {
            cornerLayer(this.cornerDirections, 0.46, 0.12, capThickness, capY, 0.006)
        } else if (!lowDetail && this.precision <= 5) {
            const joint = bonded ? (layer % 2 === 0 ? -0.12 : 0.12) + variation.signed(0, 10) * 0.05
                : variation.signed(0, 10) * 0.16
            straightCourse(0.12, capThickness, capY, 0.012, joint)
        } else if (bonded) {
            straightCourse(0.12, capThickness, capY, 0.008)
        } else {
            alongWall(0.984, 0.12, capThickness, 0, capY)
        }

        if (candidates) {
            const limit = lowDetail ? 2 : 4
            const severity = (this.damage - 1) / 9
            candidates.sort((a, b) => a.priority - b.priority)
            for (const [rank, candidate] of candidates.entries()) {
                // Higher levels keep the stones that have already fallen and may dislodge more.
                if (rank < limit && severity >= (rank + variation.unit(rank, 13)) / limit) {
                    this.addFallenStone(candidate, rank, variation, candidate.layer === courseCount)
                    if (roughness > 0) firstRevealedLayer = Math.min(firstRevealedLayer, candidate.layer - 1)
                } else {
                    addStone(candidate.matrix, candidate.seed, candidate.layer)
                }
            }
        }
        if (layers) MasonryWithoutSun.markExposedTops(layers, this.position, roughness > 0, firstRevealedLayer)
        const boxes = StaticSunShadowBoxes.walls
        if (StaticSunShadowBoxes.batch && !Lights.indoor && wallHeight > 0) {
            const height = (variedHeight + this.previewHeightOffset) * (1 - (this.damage - 1) / 90)
            const width = this.width * 0.94
            const x = origin.x + this.segmentX, z = origin.z + this.segmentZ
            const y = baseY - 0.5 + height / 2
            if (this.cornerDirections && this.cornerSpans) {
                for (const [index, direction] of this.cornerDirections.entries()) {
                    const span = this.cornerSpans[index]
                    const length = span.scale * 0.5
                    const axisX = direction.x * span.cos + direction.z * span.sin
                    const axisZ = direction.z * span.cos - direction.x * span.sin
                    boxes.push(Matrix.Scaling(length + width / 2, height, width)
                        .multiply(Matrix.RotationY(Math.atan2(-axisZ, axisX)))
                        .setTranslationFromFloats(x + axisX * (length / 2 - width / 4), y, z + axisZ * (length / 2 - width / 4)))
                }
            } else {
                const yaw = (alongX ? 0 : Math.PI / 2) + (this.straightSpan?.yaw ?? 0)
                boxes.push(Matrix.Scaling(this.straightSpan?.scale ?? 1, height, width)
                    .multiply(Matrix.RotationY(yaw)).setTranslationFromFloats(x, y, z))
            }
        }
    }

    private addFallenStone(stone: WallStone, rank: number, variation: ReturnType<typeof createSineStaticVariation>, crown: boolean) {
        const sample = (channel: number) => variation.unit(stone.part, channel)
        const sin = Math.sin(stone.wallYaw), cos = Math.cos(stone.wallYaw)
        const inner = this.cornerDirections?.find(direction => stone.alongX ? direction.z !== 0 : direction.x !== 0)
        let side = inner ? -Math.sign(inner.x * sin + inner.z * cos)
            : ((rank + Math.floor(variation.unit(0, 14) * 2)) % 2 ? 1 : -1)
        const leaning = sample(15) < 0.42
        const reach = (leaning ? 0.32 + sample(16) * 0.12 : 0.53 + sample(16) * 0.27)
            + (this.width - DEFAULT_STONE_WALL_WIDTH) * 0.5
        const stagger = (sample(17) - 0.5) * 0.32
        const sourceX = stone.matrix.m[12] + cos * stagger
        const sourceZ = stone.matrix.m[14] - sin * stagger
        const map = WorldDataManager.getBlockMap()
        let x = sourceX + sin * side * reach
        let z = sourceZ + cos * side * reach
        let tileX = Math.round(x), tileZ = Math.round(z)
        if (!map[tileX]?.[tileZ]?.type) {
            side = -side
            x = sourceX + sin * side * reach
            z = sourceZ + cos * side * reach
            tileX = Math.round(x)
            tileZ = Math.round(z)
        }
        const tile = map[tileX]?.[tileZ]
        const ground = tile?.type ? tile.totalHeight + BuildingManager.getFloorHeightAtTile(tileX, tileZ)
            : this.renderPosition.y
        const yaw = stone.wallYaw + (sample(18) - 0.5) * (leaning ? 0.8 : 2.6)
        const pitch = leaning ? -side * (0.24 + sample(19) * 0.62) : (sample(19) - 0.5) * 0.35
        const roll = leaning ? (sample(20) - 0.5) * 0.48 : (sample(20) - 0.5) * 0.28
        const matrix = Matrix.Scaling(stone.width, stone.height, stone.depth)
            .multiply(Matrix.RotationYawPitchRoll(yaw, pitch, roll))
        const halfHeight = (Math.abs(matrix.m[1]) + Math.abs(matrix.m[5]) + Math.abs(matrix.m[9])) * 0.5
        matrix.setTranslationFromFloats(x, ground + halfHeight + 0.48, z)
        MasonryWithoutSun.add(matrix, new Vector3(x, ground, z), stone.seed, false, this.roughness, true, crown)
    }
}
