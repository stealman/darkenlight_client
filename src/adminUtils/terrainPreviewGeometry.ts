import { Matrix, Vector2, Vector3 } from '@babylonjs/core'
import { TerrainEnum1 } from '@/babylon/materials'
import { terrainVerticalBevelMask } from '@/babylon/world/beveledTerrain'
import {
    createBeveledTerrainVertexData, TERRAIN_BEVEL_DROP, TERRAIN_VERTICAL_BEVEL_WIDTH,
    TerrainVerticalCorner,
} from '@/babylon/world/beveledTerrainBlock'
import { isSnowRoof, outdoorSurfaceHeight, terrainRoofCornerSteps, terrainRoofShape, terrainSurfaceAtlasType as atlasType,
    TERRAIN_CARDINAL_EDGES, TERRAIN_ROOF_CORNERS as ROOF_CORNERS,
    TERRAIN_STEP_HEIGHT as MIN_TERRACE_STEP } from '@/babylon/world/terrainRoofShape'
import type { TerrainRenderData } from '@/babylon/world/terrainRenderData'
import { createWaterBedSlope } from '@/babylon/world/terrainWaterBed'
import { createBedrockWall, createTerrainCliffPanel } from '@/babylon/world/terrainCliffPanel'
import { TERRAIN_SLOPE_MAX_STEP } from '@/babylon/world/terrainSlopeProfiles'
import { getTerrainHeightOffset, WATER_BLOCK_TYPE } from '@/babylon/world/terrainManager'
import type { MapBlock } from '@/data/worldDataManager'
import { getRockDeposit, muddyDirtPatterns, TERRAIN_ATLAS_TILES } from './terrainAtlasPreview'
import { TerrainPreviewBatch } from './terrainPreviewBatch'
import type { TerrainPreviewTriangle } from './terrainPreviewBatch'
import type { TerrainPreviewSlopes } from './terrainPreviewSlopes'

const WALL_DIRECTIONS = [[0, -1], [-1, 0], [0, 1], [1, 0]] as const
const WALL_UNDERLAP = 0.60
const POND_FLOOR_DEPTH = 0.65
const ROCK = TerrainEnum1.TERRAIN_ROCK.index
const DIRT = TerrainEnum1.TERRAIN_DIRT.index
const MUDDY_DIRT = TerrainEnum1.TERRAIN_MUDDY_DIRT.index
const WALL_ROTATIONS = WALL_DIRECTIONS.map((_, index) => Matrix.RotationYawPitchRoll(
    index * Math.PI / 2, -Math.PI / 2, 0,
))
const wallUvs = (patterns: typeof muddyDirtPatterns) => patterns.find(pattern => pattern.size === 1)!
    .origins.map(([left, top]) => new Vector2(left, TERRAIN_ATLAS_TILES - top - 1))
const MUD_WALL_UVS = wallUvs(muddyDirtPatterns)
// For rock, uvc.x selects the horizontal axis and negative Y distinguishes the wall from a roof.
const ROCK_WALL_UVS = WALL_DIRECTIONS.map(([, dz]) => new Vector2(Math.abs(dz), -1))
const PROFILE_WALL_UVS = WALL_DIRECTIONS.map(([, dz]) => new Vector2(Math.abs(dz), -2))
const SHELF_WALL_UVS = WALL_DIRECTIONS.map(([, dz]) => new Vector2(Math.abs(dz), -3))
const VERTICAL_CORNERS = [
    [-1, -1, TerrainVerticalCorner.NorthWest], [1, -1, TerrainVerticalCorner.NorthEast],
    [1, 1, TerrainVerticalCorner.SouthEast], [-1, 1, TerrainVerticalCorner.SouthWest],
] as const

export function getTerrainPreviewHeight(block?: MapBlock) {
    if (!block || block.type <= 0) return undefined
    if (block.type === WATER_BLOCK_TYPE) return block.height - POND_FLOOR_DEPTH
    return isSnowRoof(block) ? block.totalHeight : block.height + getTerrainHeightOffset(block, false)
}

export type TerrainPreviewSurfaces = {
    stride: number
    width: number
    originX: number
    originZ: number
    includeTile?: (x: number, z: number) => boolean
    compiled?: TerrainRenderData
    atlasTops: ReadonlyMap<number, Map<number, number>>
    roofs: ReadonlyMap<number, TerrainPreviewTriangle[]>
    wetCorners: ReadonlyMap<number, number>
    rockDeposits: ReadonlyMap<number, number>
    cornerFloors: ReadonlyMap<number, TerrainPreviewTriangle[]>
    walls: TerrainPreviewBatch
    dirtWalls: TerrainPreviewBatch
    rockWalls: TerrainPreviewBatch
}

export type TerrainWallContact = {
    x: number
    z: number
    lowerX: number
    lowerZ: number
    topY: number | undefined
    bottomY: number | undefined
}

function addWaterFloorWalls(batch: TerrainPreviewBatch, x: number, z: number, floor: number, originX: number, originZ: number,
    heightAt: (x: number, z: number) => number | undefined) {
    WALL_DIRECTIONS.forEach(([dx, dz], side) => {
        const bottom = heightAt(x + dx, z + dz)
        if (bottom === undefined || bottom >= floor) return
        const height = floor - bottom
        const matrix = Matrix.Scaling(1, 1, height).multiply(WALL_ROTATIONS[side])
        matrix.setTranslationFromFloats(x + dx * 0.5, floor - height / 2, z + dz * 0.5)
        batch.addPlane(matrix, wallUv(x + originX, z + originZ, side, 0, false))
    })
}

export function createTerrainPreviewGeometry(atlasTypes: readonly number[]) {
    const templates = new Map<string, TerrainPreviewTriangle[]>()
    const getTemplate = (mask: number, heightOffset: number, cornerSteps?: readonly number[]) => {
        const key = `${mask}:${heightOffset}:${cornerSteps?.join(',') ?? ''}`
        let faces = templates.get(key)
        if (!faces) {
            faces = []
            const {positions, normals, indices} = createBeveledTerrainVertexData(mask, heightOffset, cornerSteps)
            for (let i = 0; i < indices!.length; i += 3) {
                const a = indices![i] * 3, b = indices![i + 1] * 3, c = indices![i + 2] * 3
                const normal = Vector3.FromArray(normals!, a)
                if (normal.y < -1e-6) continue
                faces.push({
                    normal,
                    points: [Vector3.FromArray(positions!, a), Vector3.FromArray(positions!, b), Vector3.FromArray(positions!, c)],
                })
            }
            templates.set(key, faces)
        }
        return faces
    }

    const render = (map: MapBlock[][], takeWall?: (contact: TerrainWallContact, triangles: number) =>
        TerrainPreviewBatch | undefined, includeTile?: (x: number, z: number) => boolean,
                    originX = 0, originZ = 0, previewWater = true, localBoundaries = false,
                    compiled?: TerrainRenderData, slopes?: TerrainPreviewSlopes, blockTerrain = false, rockDetail = 0): TerrainPreviewSurfaces => {
        const walls = new TerrainPreviewBatch()
        const dirtWalls = new TerrainPreviewBatch()
        const rockWalls = new TerrainPreviewBatch()
        const stride = map[0]?.length ?? 0
        const atlasTops = new Map(atlasTypes.map(type => [type, new Map<number, number>()]))
        const roofs = new Map<number, TerrainPreviewTriangle[]>()
        const wetCorners = new Map<number, number>()
        const rockDeposits = new Map<number, number>()
        const cornerFloors = new Map<number, TerrainPreviewTriangle[]>()
        // The outdoor slope mesh and every neighboring face use the same tile corners.
        const bevelTerrain = previewWater && !slopes && !blockTerrain
        const heights = map.map(row => row.map(block => !previewWater ? outdoorSurfaceHeight(block)
            : localBoundaries && block.type > 0 && block.type !== WATER_BLOCK_TYPE ? block.height
                : getTerrainPreviewHeight(block)))
        const heightAt = (x: number, z: number) => heights[x]?.[z]
        const snowAt = (x: number, z: number) => isSnowRoof(map[x]?.[z])
        const shapes = (x: number, z: number) => {
            const top = heightAt(x, z)
            if (top === undefined) return 0
            const tile = map[x][z]
            const isLevelWater = (tx: number, tz: number) => {
                const neighbor = map[tx]?.[tz]
                return neighbor?.type === WATER_BLOCK_TYPE && neighbor.height === tile.height
            }
            // A level bank meets the rounded water bed at the full height of its roof.
            if (TERRAIN_CARDINAL_EDGES.some(([dx, dz]) => isLevelWater(x + dx, z + dz))
                || ROOF_CORNERS.some(([dx, dz]) => isLevelWater(x + dx, z + dz))) {
                return terrainRoofShape(x, z, tile, top, (tx, tz) => isLevelWater(tx, tz) ? tile.height : heightAt(tx, tz), snowAt)
            }
            return compiled ? compiled.shapes[(x + originX) * compiled.depth + z + originZ]
                : terrainRoofShape(x, z, tile, top, heightAt, snowAt)
        }
        for (let x = 0; x < map.length; x++) {
            for (let z = 0; z < map[x].length; z++) {
                const block = map[x][z]
                if (block.type <= 0) continue
                if (block.type === WATER_BLOCK_TYPE) {
                    const floor = heights[x][z]!
                    walls.tile = x * stride + z
                    atlasTops.get(MUDDY_DIRT)!.set(walls.tile, floor)
                    if (!includeTile || includeTile(x, z)) {
                        const slope = createWaterBedSlope(x, z, floor, block.height, heightAt, originX, originZ)
                        if (slope) roofs.set(walls.tile, slope)
                        if (!previewWater) addWaterFloorWalls(walls, x, z, floor, originX, originZ, heightAt)
                    }
                    continue
                }
                const isRock = block.type === ROCK
                const baseWallBatch = isRock ? rockWalls : block.type === DIRT ? dirtWalls : walls
                const atlas = atlasTops.get(atlasType(block)) ?? atlasTops.get(DIRT)!
                const useRockDeposit = isRock && !block.snowed
                const top = heights[x][z]!
                const key = x * stride + z
                atlas.set(key, top)
                if (includeTile && !includeTile(x, z)) {
                    // A clipped corner on a neighboring cliff can expose part of this chunk's floor.
                    if (bevelTerrain && WALL_DIRECTIONS.some(([dx, dz]) => includeTile(x + dx, z + dz))) {
                        const bottom = Math.min(...WALL_DIRECTIONS.map(([dx, dz]) => heights[x + dx]?.[z + dz] ?? -1))
                        for (let level = block.height; level > bottom + 1e-6; level--) {
                            const vertical = terrainVerticalBevelMask(map, x, z, level)
                            if (vertical) addCornerFloors(cornerFloors, heights, shapes, x, z, level, vertical)
                        }
                    }
                    continue
                }
                const flatSnowRoof = isSnowRoof(block)
                const adjacent = WALL_DIRECTIONS.map(([dx, dz]) => heights[x + dx]?.[z + dz])
                const lower = adjacent.map(height => height ?? -1)
                const shape = shapes(x, z)
                const bevel = bevelTerrain ? shape & 255 : 0
                const wetMask = shape >> 12
                const bottom = Math.min(...lower)
                const slopeRoof = slopes?.roof(x, z)
                const tileRoof: TerrainPreviewTriangle[] = slopeRoof ?? []
                const cliffs = !blockTerrain && !bevelTerrain && top - bottom > TERRAIN_SLOPE_MAX_STEP && WALL_DIRECTIONS.map(([dx, dz]) => {
                    const neighbor = map[x + dx]?.[z + dz]
                    return !!neighbor && neighbor.type > 0 && neighbor.type < WATER_BLOCK_TYPE
                        && block.height - neighbor.height > TERRAIN_SLOPE_MAX_STEP
                })
                const bedrock = !!rockDetail && isRock && !blockTerrain && !bevelTerrain
                const rampWalls = (slopes || bedrock) ? WALL_DIRECTIONS.map(([dx, dz], side) => {
                    const wall = slopes?.wall(x, z, dx, dz, !!cliffs && cliffs[side], bedrock)
                    if (wall || !bedrock || adjacent[side] === undefined || top - lower[side] < .5) return wall
                    const foot = lower[side]
                    const joins = (sign: number) => {
                        const tx = x - sign * dz, tz = z + sign * dx
                        return map[tx]?.[tz]?.type === ROCK && heightAt(tx, tz) === top
                            && heightAt(tx + dx, tz + dz) === foot && (!slopes || slopes.levelWall(tx, tz, dx, dz))
                    }
                    return createBedrockWall(x, z, dx, dz, x + originX, z + originZ, rockDetail,
                        [{u: 0, top, foot}, {u: 1, top, foot}], joins(-1), joins(1))
                }) : undefined
                baseWallBatch.tile = key

                for (let level = block.height, layer = 0; layer === 0 || level > bottom + 1e-6; level--, layer++) {
                    const upper = layer === 0 ? top : level
                    const heightOffset = upper - level
                    const base = level - 1
                    const vertical = bevelTerrain ? terrainVerticalBevelMask(map, x, z, level) : 0
                    const mask = (layer === 0 ? bevel : 0) | vertical
                    if (vertical) addCornerFloors(cornerFloors, heights, shapes, x, z, level, vertical)
                    const dirtEdgesAt = (side: number) => {
                        const foot = adjacent[side]
                        if (foot === undefined || top - foot <= MIN_TERRACE_STEP) return undefined
                        const [dx, dz] = WALL_DIRECTIONS[side]
                        const lowerBlock = map[x + dx][z + dz]
                        const lowerAtlas = lowerBlock.type !== ROCK && atlasTops.has(lowerBlock.type) && !lowerBlock.snowed
                            && !lowerBlock.deposit
                        return {
                            top: layer === 0 && !block.snowed ? top : undefined,
                            foot: (!isRock || (localBoundaries && (lowerBlock.type === MUDDY_DIRT || lowerBlock.type === DIRT)))
                                && lowerAtlas && foot >= base - 1e-6 ? foot : undefined,
                        }
                    }
                    const wallBatch = (side: number, triangles: number) => {
                        const foot = adjacent[side]
                        if (!takeWall || foot === undefined || top - foot <= MIN_TERRACE_STEP) return baseWallBatch
                        const topY = layer === 0 ? top - (bevelTerrain && !flatSnowRoof ? TERRAIN_BEVEL_DROP : 0) : undefined
                        const bottomY = (bedrock && rampWalls?.[side]) || foot >= base - 1e-6 ? foot : undefined
                        const [dx, dz] = WALL_DIRECTIONS[side]
                        const batch = takeWall({x, z, lowerX: x + dx, lowerZ: z + dz, topY, bottomY}, triangles) ?? baseWallBatch
                        batch.tile = key
                        return batch
                    }
                    if (!mask) {
                        for (let side = 0; side < WALL_DIRECTIONS.length; side++) {
                            const rampWall = rampWalls?.[side]
                            if (rampWall) {
                                if (layer === 0 && rampWall.length) {
                                    const batch = wallBatch(side, rampWall.length)
                                    const uv = wallUv(x + originX, z + originZ, side, 0, isRock)
                                    const [dx, dz] = WALL_DIRECTIONS[side]
                                    const foot = adjacent[side]!
                                    const vScale = cliffs && cliffs[side] ? 1 / Math.max(1, top - foot) : 1
                                    const project = (p: Vector3) => new Vector2(-dz * (p.x - x) + dx * (p.z - z) + 0.5,
                                        Math.max(0, Math.min(1, (p.y - foot) * vScale)))
                                    const dirtEdges = dirtEdgesAt(side)
                                    for (const face of rampWall) {
                                        const [a, b, c] = face.points
                                        const cliff = face.cliff
                                        const origin = !cliff ? uv : cliff.shelf ? SHELF_WALL_UVS[side] : PROFILE_WALL_UVS[side]
                                        batch.addTriangle(face, origin, cliff?.heights ?? [project(a), project(b), project(c)], dirtEdges)
                                    }
                                }
                                continue
                            }
                            const height = Math.min(1 + heightOffset, upper - lower[side])
                            if (height <= 1e-6) continue
                            const [dx, dz] = WALL_DIRECTIONS[side]
                            const overlap = adjacent[side] !== undefined && lower[side] >= base - 1e-6 ? WALL_UNDERLAP : 0
                            const wallHeight = height + overlap
                            const uv = wallUv(x + originX, z + originZ, side, layer, isRock)
                            const dirtEdges = dirtEdgesAt(side)
                            if (cliffs && cliffs[side]) {
                                const cx = x + dx * 0.5, cz = z + dz * 0.5, bottomY = upper - wallHeight
                                const faces = createTerrainCliffPanel([
                                    new Vector3(cx + dz * 0.5, bottomY, cz - dx * 0.5),
                                    new Vector3(cx - dz * 0.5, bottomY, cz + dx * 0.5),
                                    new Vector3(cx - dz * 0.5, upper, cz + dx * 0.5),
                                    new Vector3(cx + dz * 0.5, upper, cz - dx * 0.5),
                                ], dx, dz, x + originX, z + originZ, level)
                                const batch = wallBatch(side, faces.length)
                                const project = (p: Vector3) => new Vector2(-dz * (p.x - cx) + dx * (p.z - cz) + 0.5,
                                    1 + (p.y - upper) / height)
                                for (const face of faces) {
                                    const [a, b, c] = face.points
                                    batch.addTriangle(face, uv, [project(a), project(b), project(c)], dirtEdges)
                                }
                                continue
                            }
                            const matrix = Matrix.Scaling(1, 1, wallHeight).multiply(WALL_ROTATIONS[side])
                            matrix.setTranslationFromFloats(x + dx * 0.5, upper - wallHeight / 2, z + dz * 0.5)
                            wallBatch(side, 2).addPlane(matrix, uv, {bottomV: -overlap / height, dirtEdges})
                        }
                        continue
                    }

                    for (const face of getTemplate(mask, heightOffset, layer === 0 ? terrainRoofCornerSteps(shape) : undefined)) {
                        const {normal} = face
                        const isRoof = normal.y > 1e-6
                        if (isRoof && layer !== 0) continue
                        // Straight sides only face their own neighbor. Diagonal faces span two exposed sides.
                        const side = normal.z < -1e-6 ? 0 : normal.x < -1e-6 ? 1 : normal.z > 1e-6 ? 2 : 3
                        if (!isRoof && upper <= lower[side] + 1e-6) continue
                        const xSide = normal.x < 0 ? 1 : 3
                        const zSide = normal.z < 0 ? 0 : 2
                        const contactSide = Math.abs(normal.x) > 1e-6 && Math.abs(normal.z) > 1e-6
                            ? (lower[xSide] >= lower[zSide] ? xSide : zSide) : side
                        const wallBase = adjacent[contactSide]
                        // Keep the soft shadow map covered just below the receiver, without lowering the roof.
                        const underlap = !isRoof && wallBase !== undefined && wallBase >= base - 1e-6 ? WALL_UNDERLAP : 0
                        const lowerBy = (point: Vector3) => point.y <= -0.5 + 1e-6 ? underlap : 0
                        const [a, b, c] = face.points
                        const toWorld = (point: Vector3) =>
                            new Vector3(x + point.x, upper + (point.y - 0.5) * (1 + heightOffset) - lowerBy(point), z + point.z)
                        const triangle: TerrainPreviewTriangle = {
                            points: [toWorld(a), toWorld(b), toWorld(c)],
                            normal: new Vector3(normal.x, normal.y / (1 + heightOffset), normal.z).normalize(),
                        }
                        if (isRoof) {
                            tileRoof.push(triangle)
                        } else {
                            const project = (point: Vector3) =>
                                new Vector2(-normal.z * point.x + normal.x * point.z + 0.5,
                                    point.y + 0.5 - lowerBy(point) / (1 + heightOffset))
                            wallBatch(contactSide, 1).addTriangle(triangle, wallUv(x + originX, z + originZ, side, layer, isRock),
                                [project(a), project(b), project(c)], dirtEdgesAt(contactSide))
                        }
                    }
                }

                const rockDeposit = useRockDeposit ? getRockDeposit(block) : 0
                if (rockDeposit) rockDeposits.set(key, rockDeposit)
                if (tileRoof.length) roofs.set(key, tileRoof)
                if (wetMask && !slopeRoof) wetCorners.set(key, wetMask)
            }
        }
        return {stride, width: map.length, originX, originZ, includeTile, compiled,
            atlasTops, roofs, wetCorners, rockDeposits, cornerFloors, walls, dirtWalls, rockWalls}
    }
    return {render}
}

function addCornerFloors(
    floors: Map<number, TerrainPreviewTriangle[]>, heights: (number | undefined)[][], shapes: (x: number, z: number) => number,
    x: number, z: number, level: number, vertical: number,
) {
    for (const [dx, dz, bit] of VERTICAL_CORNERS) {
        if (!(vertical & bit)) continue
        const sideX = heights[x + dx][z]
        const sideZ = heights[x][z + dz]
        if (sideX === undefined || sideZ === undefined) continue
        const floorHeight = Math.max(sideX, sideZ)
        // Close the bevel only where it meets the next terrace.
        if (floorHeight < level - 1 - 1e-6) continue
        const donorX = sideX >= sideZ ? x + dx : x
        const donorZ = sideX >= sideZ ? z : z + dz
        const key = donorX * heights[0].length + donorZ
        const cornerX = x + dx / 2, cornerZ = z + dz / 2
        const heightAt = (tileX: number, tileZ: number, px: number, pz: number) => {
            const index = ROOF_CORNERS.findIndex(([sx, sz]) =>
                sx === Math.sign(px - tileX) && sz === Math.sign(pz - tileZ))
            return heights[tileX][tileZ]! + terrainRoofCornerSteps(shapes(tileX, tileZ))[index] * TERRAIN_BEVEL_DROP
        }
        const y = heightAt(donorX, donorZ, cornerX, cornerZ)
        const edgeX = sideZ === floorHeight ? heightAt(x, z + dz, cornerX - dx, cornerZ) : y
        const edgeZ = sideX === floorHeight ? heightAt(x + dx, z, cornerX, cornerZ - dz) : y
        const corner = new Vector3(cornerX, y, cornerZ)
        const towardX = new Vector3(cornerX - dx * TERRAIN_VERTICAL_BEVEL_WIDTH,
            y + (edgeX - y) * TERRAIN_VERTICAL_BEVEL_WIDTH, cornerZ)
        const towardZ = new Vector3(cornerX,
            y + (edgeZ - y) * TERRAIN_VERTICAL_BEVEL_WIDTH, cornerZ - dz * TERRAIN_VERTICAL_BEVEL_WIDTH)
        const points: TerrainPreviewTriangle['points'] = dx === dz
            ? [corner, towardX, towardZ] : [corner, towardZ, towardX]
        const triangle = {points, normal: Vector3.Cross(points[2].subtract(corner), points[1].subtract(corner)).normalize()}
        const tileFloors = floors.get(key)
        if (tileFloors) tileFloors.push(triangle)
        else floors.set(key, [triangle])
    }
}

function wallUv(x: number, z: number, side: number, layer: number, isRock: boolean) {
    if (isRock) return ROCK_WALL_UVS[side]
    const hash = Math.imul(x + 1, 73856093) ^ Math.imul(z + 1, 19349663)
        ^ Math.imul(side + layer * WALL_DIRECTIONS.length, 83492791)
    return MUD_WALL_UVS[(hash >>> 0) % MUD_WALL_UVS.length]
}
