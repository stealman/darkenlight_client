import { Matrix } from '@babylonjs/core'
import type { Mesh, Scene, TransformNode, Vector2 } from '@babylonjs/core'
import type { PBRCustomMaterial } from '@babylonjs/materials'
import { TerrainEnum1 } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { FoliageManager, GRASS_ROOT_INSET } from '@/babylon/world/foliageManager'
import { MapBlock } from '@/data/worldDataManager'
import { createMuddyDirtFoliageProfiles, createMuddyDirtFootFoliage, LOW_GRASS, MUDDY_DRY_GRASS } from './muddyDirtFoliage'
import { createWinterGrassFoliage, createGrassFootTufts, DRY_GRASS, GRASS_ROW, rockPebbleOffset, styleGroundFoliage } from './winterGrassFoliage'
import type { GrassTuft } from '@/babylon/world/grassRenderer'
import { createGrassGrowth } from '@/babylon/world/grassPlacement'
import type { GrassSource } from '@/babylon/world/grassPlacement'
import { createWaterEdgeTufts, insetTuftFromLedges } from './terrainFoliagePatches'
import { createRockWallLichen, createRockFoliage, styleRockLichen } from './rockFoliage'
import foliageAtlasUrl from './assets/muddy-dirt-foliage.png'
import foliageNormalAtlasUrl from './assets/muddy-dirt-foliage-normal.png'

const MUDDY_DIRT = TerrainEnum1.TERRAIN_MUDDY_DIRT.index
const DIRT = TerrainEnum1.TERRAIN_DIRT.index
const GRASS = TerrainEnum1.TERRAIN_GRASS.index
const WINTER_GRASS = TerrainEnum1.TERRAIN_GRASS_WINTER.index
const GRASS_TYPES = [WINTER_GRASS, GRASS] as const
const isGrass = (type: number) => type === WINTER_GRASS || type === GRASS
const ROCK = TerrainEnum1.TERRAIN_ROCK.index
const grassRows = new Set([GRASS_ROW, LOW_GRASS, DRY_GRASS, MUDDY_DRY_GRASS])

export function createTerrainFoliageRenderer(scene: Scene, parent: TransformNode, wallDecals = true, density = 1, ground = true) {
    const renderer = {...FoliageManager}
    const tuftScale = Matrix.Identity()
    if (ground) {
        renderer.initialize(scene, parent, {atlasUrl: foliageAtlasUrl, normalAtlasUrl: foliageNormalAtlasUrl})
        const groundMesh = renderer.groundMesh!
        groundMesh.receiveShadows = true
        styleGroundFoliage(groundMesh.material as PBRCustomMaterial)
        const lichen = renderer.blendedGroundMesh
        if (lichen) {
            lichen.receiveShadows = true
            const material = lichen.material as PBRCustomMaterial
            material.albedoColor.set(0.82, 0.84, 0.81)
            styleRockLichen(material)
        }
    }

    const render = (map: MapBlock[][], {
        atPondBank = () => false, transitionWeight = () => 0, canDecorate = () => true,
        visible = () => true, originX = 0, originZ = 0, submit, placeGrass, grassSources = [], surfaceHeightAt,
    }: {
        atPondBank?: (x: number, z: number) => boolean
        transitionWeight?: (x: number, z: number) => number
        canDecorate?: (x: number, z: number) => boolean
        visible?: (x: number, z: number) => boolean
        originX?: number
        originZ?: number
        submit?: (mesh: Mesh, matrices: Matrix[], uv: Vector2[]) => void
        placeGrass?: (tuft: GrassTuft) => void
        grassSources?: readonly GrassSource[]
        surfaceHeightAt?: (x: number, z: number) => number | undefined
    }) => {
        if (!ground && !placeGrass) return
        const supportsFoliage = (block: MapBlock, x: number, z: number) => !block.snowed && !atPondBank(x, z)
            && !block.stonePath && !block.beigeStonePath
            && canDecorate(x, z)
            && (block.type === MUDDY_DIRT || isGrass(block.type) || block.type === ROCK)
        // Plain dirt and snowy winter grass share the muddy-dirt foliage profile.
        const foliageMap = map.map((row, x) => row.map((block, z) => {
            if (atPondBank(x, z)) return block
            const type = block.type === DIRT || (block.snowed && isGrass(block.type)) ? MUDDY_DIRT : block.type
            if (!block.snowed && type === block.type) return block
            return Object.assign(new MapBlock(block.height, type), block, {type, snowed: false})
        }))
        const profiles = createMuddyDirtFoliageProfiles(foliageMap, Lights.sunLight.direction, originX, originZ, ground)
        const growth = placeGrass ? createGrassGrowth(map, originX, originZ, grassSources, isGrass) : undefined
        if (ground) profiles.set(ROCK, createRockFoliage(originX, originZ))
        const muddyFoot = createMuddyDirtFootFoliage(foliageMap, Lights.sunLight.direction, originX, originZ, ground, !!placeGrass)
        const blendedDecals = ground && wallDecals ? createRockWallLichen(map, originX, originZ) : []
        const footTufts = placeGrass ? [...GRASS_TYPES.flatMap(type => createGrassFootTufts(foliageMap, type, originX, originZ)),
            ...muddyFoot.tufts] : []
        const grassFoliage = createWinterGrassFoliage(transitionWeight, originX, originZ)
        for (const type of GRASS_TYPES) profiles.set(type, grassFoliage)
        const shoreTufts = placeGrass ? createWaterEdgeTufts(foliageMap, profiles, originX, originZ) : []
        renderer.renderFoliageArea(foliageMap, supportsFoliage, {
            profiles,
            originX,
            originZ,
            visibleTile: visible,
            submit,
            extraTufts: [...footTufts, ...shoreTufts],
            grassRows,
            grassDensity: growth?.atTile,
            placeTuft: placeGrass && growth ? (matrix, row, edge) => {
                const dry = row === DRY_GRASS || row === MUDDY_DRY_GRASS
                const x = Math.round(matrix.m[12]), z = Math.round(matrix.m[14])
                const block = map[x]?.[z]
                if (!block || block.type === ROCK || !supportsFoliage(foliageMap[x][z], x, z) || !visible(x, z)) return
                // Ledge and bank tufts bypass the regular density pass.
                if (block.snowed && edge && FoliageManager.roll(
                    Math.round((originX + matrix.m[12]) * 1024), Math.round((originZ + matrix.m[14]) * 1024), 6121,
                ) > .26) return
                const scale = growth.scaleAt(matrix.m[12], matrix.m[14], x, z)
                if (scale > 1) {
                    Matrix.ScalingToRef(scale, scale, scale, tuftScale)
                    tuftScale.multiplyToRef(matrix, matrix)
                }
                insetTuftFromLedges(foliageMap, matrix)
                const y = surfaceHeightAt?.(matrix.m[12], matrix.m[14]) ?? block.totalHeight
                matrix.setTranslationFromFloats(matrix.m[12] + originX, y - GRASS_ROOT_INSET, matrix.m[14] + originZ)
                if (!growth.permits(matrix.m[12], matrix.m[14])) return
                placeGrass({matrix, tone: dry ? 2 : block.type === GRASS ? 0 : 1, snowed: block.snowed})
            } : undefined,
            groundDecals: muddyFoot.pebbles,
            blendedDecals,
            mapAtlasOffset: (uv, matrix, layer) => {
                if (surfaceHeightAt?.(matrix.m[12], matrix.m[14]) !== undefined) return undefined
                const x = Math.round(matrix.m[12]), z = Math.round(matrix.m[14])
                const block = map[x]?.[z]
                if (!block || block.snowed || !supportsFoliage(foliageMap[x][z], x, z) || !visible(x, z)) return undefined
                // Keep the same spatial subset whenever a region is rebuilt.
                if (density < 1 && FoliageManager.roll(
                    Math.round((originX + matrix.m[12]) * 1024),
                    Math.round((originZ + matrix.m[14]) * 1024), 6120,
                ) >= density) return undefined
                return block.type === ROCK ? rockPebbleOffset(uv, matrix, layer, originX, originZ) : uv
            },
        })
    }
    return {render, meshes: [renderer.groundMesh, renderer.blendedGroundMesh].filter((mesh): mesh is Mesh => mesh !== null)}
}
