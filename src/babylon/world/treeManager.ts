import { Scene, TransformNode, Vector2, Vector3 } from '@babylonjs/core'
import type { IdlePreparation } from '../scene/idlePreparation'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { GreyveinThornBatch } from './trees/greyveinThorn'
import type { Ray } from '@babylonjs/core'
import { WorldDataManager } from '@/data/worldDataManager'
import { WorldAreaManager } from '@/data/worldAreaManager'
import { MyPlayer } from '@/data/myPlayer'
import { ViewportManager } from '@/utils/viewport'
import { TargetingManager } from '@/gui/targettingManager'
import type { Targetable } from '@/gui/targettingManager'
import { Lights } from '@/babylon/scene/lights'
import { Renderer } from '@/babylon/scene/renderer'
import { TREE_STATIC_LIGHT_LIMITS } from '@/babylon/scene/lighting/lightConfig'
import { Settings } from '@/settings/settings'
import { segmentAabbHitDistance } from '@/babylon/geometryUtils'
import { CollisionGrid } from './collisionGrid'
import { outdoorSurfaceHeight } from './terrainRoofShape'
import { createStaticVariation } from './statics/staticVariation'
import { Stump } from './statics/objects/campObjects'
import { TreeVariants } from './trees/treeGenerator'
import { TREE_PREFAB_COUNT, worldTreePrefab } from './trees/treePrefabs'
import { getTreeInstanceTemplates } from './trees/treeInstanceTemplates'
import { getTreeModelBounds, TreeCameraFrustum } from './trees/treeRevealBounds'
import { defaultTreeFoliage, isTreeSize, treeFoliageOptions, type TreeFoliage } from '@game/world/treeAppearance'
import { createTreeSnowFootprint, hasSnowNearTree, treeGroundType, treeSnowFootprintInRegion, treeSnowRegion } from './trees/treeGroundSurface'
import type { TreeSnowFootprint, TreeSnowRegion } from './trees/treeGroundSurface'
import { clearShrubPressure, shrubMotion } from './foliageMotion'
import type { TreePlacement, TreeRenderer } from './trees/treeRenderer'
import type { Shrub } from './statics/objects/shrubs'
import { castsLocalTreeShadow, requiresTreePrefab, TREE_NIGHT_FILL, TREE_SHADER, TREE_SPECIES_BY_TYPE, TREE_VARIANT_COUNT, WORLD_TREE_TYPES } from './trees/treeSpecies'
import type { TreeSurfaceDetail } from './trees/treeSpecies'

const baseTreeFeatures = TREE_SHADER.lighting | TREE_SHADER.reveal
const mediumTreeFeatures = baseTreeFeatures | TREE_SHADER.snow | TREE_SHADER.patina
const treeFeaturesByDetail: Record<TreeSurfaceDetail, number> = {
    LOW: baseTreeFeatures,
    MEDIUM: mediumTreeFeatures,
    HIGH: mediumTreeFeatures | TREE_SHADER.bark | TREE_SHADER.relief,
}

export interface TreeData {
    x: number
    z: number
    type: number
    size?: number
    foliage?: TreeFoliage
    level?: number
    depleted?: boolean
}

interface WorldTree {
    type: number
    level: number
    scale: number
    size?: number
    foliage: TreeFoliage
    cameraReachSquared: number
    position: Vector3
    visualHeight: number
    variantSlot: number
    prefabTurn?: number
    darkBark: boolean
    snowy: boolean
    placement: TreePlacement
    shadowPlacement: TreePlacement
    snowFootprint: TreeSnowFootprint
    cameraVisibility?: {revision: number, height: number, detail: TreeSurfaceDetail, visible: boolean}
}

const trees = new Map<string, WorldTree>()
const pendingStumps = new Set<WorldTree>()
const stumps = new Map<WorldTree, Stump>()
const harvestFrustum = new TreeCameraFrustum()
const placements: TreePlacement[] = []
const snowFootprints: TreeSnowFootprint[] = []
const playerCenter = Vector3.Zero()
const targetCenter = Vector3.Zero()
const treeNightFill = new Vector2(0, TREE_NIGHT_FILL)
const treeCameraFrustum = new TreeCameraFrustum()
const treeCameraTile = Vector3.Zero()
const treeCameraPosition = Vector3.Zero()
let treeCameraViewport: typeof ViewportManager.visibilityMatrix | undefined
let treeCameraRevision = 0
const nearbyVariantDistances = new Float64Array(TREE_VARIANT_COUNT)
const TREE_VARIANT_NEIGHBORHOOD = 18
const WORLD_TREE_SIZE_MULTIPLIER = .85
const tileKey = (x: number, z: number) => x + ';' + z
let renderer: TreeRenderer | undefined
let variants: TreeVariants | undefined
let nextId = 0
let previewTree: WorldTree | null = null
let previewStartTime = 0
let previewYOffset = 0
const pickOrigin = Vector3.Zero(), pickDirection = Vector3.Zero()
const pickMin = Vector3.Zero(), pickMax = Vector3.Zero()

function showStump(tree: WorldTree) {
    pendingStumps.delete(tree)
    stumps.set(tree, new Stump(311, tree.position))
    TreeManager.stumpRevision++
}

export const TreeManager = {
    collisionGrid: new CollisionGrid<WorldTree>(),
    stumpRevision: 0,
    visibleTrees: [] as WorldTree[],
    snowRegion: undefined as TreeSnowRegion | undefined,

    async initialize(scene: Scene, parent: TransformNode) {
        const {TreeRenderer} = await import('./trees/treeRenderer')
        variants = new TreeVariants(undefined, undefined, true)
        const detail = Settings.detailLevel.name as TreeSurfaceDetail
        variants.warmUp(variant => {
            getTreeInstanceTemplates(variant, detail)
            getTreeInstanceTemplates(variant, 'SHADOW')
        })
        const treeRenderer = new TreeRenderer(scene, parent,
            (mesh, shape, shadowOnly) => {
                if (!shadowOnly) return
                const near = castsLocalTreeShadow(shape)
                Lights.addShadowCaster(mesh, near, near)
            },
            (mesh, shape, shadowOnly) => {
                if (!shadowOnly) return
                const near = castsLocalTreeShadow(shape)
                Lights.removeShadowCaster(mesh, near, near)
            },
            (mesh, enabled) => {
                if (enabled) Lights.registerSharedLightMesh(mesh, TREE_STATIC_LIGHT_LIMITS[Settings.detailLevel.level - 1])
                else Lights.unregisterSharedLightMesh(mesh)
            },
            treeNightFill,
            shrubMotion,
            GreyveinThornBatch.reveal,
            WorldRenderer.towerCutouts,
        )
        renderer = treeRenderer
        scene.onDisposeObservable.addOnce(() => {
            treeRenderer.dispose()
            if (renderer !== treeRenderer) return
            renderer = undefined
            variants = undefined
            this.clearWorld()
        })
    },

    warmUpShaders(queue: IdlePreparation) {
        renderer?.warmUp(queue)
    },

    onFrame(mobs?: readonly Targetable[]) {
        treeNightFill.x = Lights.indoor ? 0 : 1 - Lights.daylightFactor
        const node = MyPlayer.myModel?.node
        if (!node || !MyPlayer.myChar) {
            renderer?.setWindCenter(null)
            renderer?.setRevealTargets(null)
            return
        }

        if (pendingStumps.size && Renderer.camera) {
            // The normal culling frustum has extra padding for streaming. Wait for the
            // entire crown to leave the actual screen, even during a camera turn.
            harvestFrustum.update(Renderer.camera.getTransformationMatrix(), 0)
            let changed = false
            for (const tree of pendingStumps) {
                const {variant, detail, position, size} = tree.placement
                if (harvestFrustum.intersects(variant.models[detail], position, size)) continue
                showStump(tree)
                changed = true
            }
            if (changed) WorldRenderer.requestStreamingRender()
        }
        playerCenter.copyFrom(node.getAbsolutePosition()).addInPlaceFromFloats(0, MyPlayer.myChar.getModelHeight() * .55, 0)
        renderer?.setWindCenter(Lights.indoor ? null : playerCenter)
        const target = TargetingManager.selectedTarget
        if (target && target !== MyPlayer.myChar) {
            const height = target.getModelHeight()
            targetCenter.copyFrom(target.getTargetMarkerPosition?.() ?? target.pos).addInPlaceFromFloats(0, height * .55, 0)
            renderer?.setRevealTargets(playerCenter, targetCenter, undefined, Math.max(height * .9, target.getBoxSize() * .8), mobs)
        } else renderer?.setRevealTargets(playerCenter, null, undefined, 0, mobs)
    },

    getTreeAt(x: number, z: number) {
        return trees.get(tileKey(x, z))
    },

    isStump(tree: WorldTree) {
        return stumps.has(tree)
    },

    occludesView(ray: Ray) {
        return !!this.pickTree(ray, ray.length, true) || GreyveinThornBatch.occludesView(ray)
    },

    pickTree(ray: Ray, maxDistance: number, firstHit = false) {
        let closest: WorldTree | undefined
        let nearest = Math.min(maxDistance, ray.length)
        for (const tree of this.visibleTrees) {
            const {variant, position, size, detail} = tree.placement
            const cos = Math.cos(variant.yaw), sin = Math.sin(variant.yaw)
            const dx = ray.origin.x - position.x, dz = ray.origin.z - position.z
            const offset = tree === previewTree ? previewYOffset : 0
            // Undo the tree placement so the ray can use the model's cached bounds.
            pickOrigin.set((cos * dx - sin * dz) / size, (ray.origin.y - position.y - offset) / size,
                (sin * dx + cos * dz) / size)
            const {x, y, z} = ray.direction
            pickDirection.set(cos * x - sin * z, y, sin * x + cos * z)
            const {min, max, pieces} = getTreeModelBounds(variant.models[detail])
            if (!Number.isFinite(segmentAabbHitDistance(pickOrigin, pickDirection, nearest / size, min, max))) continue
            for (const bounds of pieces.values()) {
                for (let i = 0; i < bounds.length; i += 6) {
                    pickMin.fromArray(bounds, i)
                    pickMax.fromArray(bounds, i + 3)
                    const distance = segmentAabbHitDistance(pickOrigin, pickDirection, nearest / size, pickMin, pickMax) * size
                    if (distance < nearest) {
                        if (firstHit) return tree
                        closest = tree
                        nearest = distance
                    }
                }
            }
        }
        return closest
    },

    consumeTrees(data: readonly TreeData[]) {
        for (const tree of data) this.addTree(tree)
    },

    addTree(data: TreeData) {
        const {x, z, type} = data
        const species = TREE_SPECIES_BY_TYPE.get(type)
        if (!variants || !species) return false
        const variation = createStaticVariation(MyPlayer.worldId, data, type)
        const size = isTreeSize(data.size) ? data.size : undefined
        const scale = (size ?? Math.round((1.1 + variation.unit(0, 4) * .6) * 10) / 10) * WORLD_TREE_SIZE_MULTIPLIER
        const defaultFoliage = defaultTreeFoliage(type)
        const foliage = data.foliage && treeFoliageOptions(type).includes(data.foliage) ? data.foliage : defaultFoliage
        const level = data.level ?? 1
        const previous = this.getTreeAt(x, z)
        if (previous?.type === type && previous.scale === scale && previous.foliage === foliage) {
            previous.level = level
            previous.size = size
            if (!data.depleted) {
                pendingStumps.delete(previous)
                if (!stumps.delete(previous)) return false
                this.stumpRevision++
                return true
            }
            if (stumps.has(previous)) return false
            if (this.visibleTrees.includes(previous)) {
                pendingStumps.add(previous)
                return false
            }
            showStump(previous)
            return true
        }
        if (previous) this.removeTreeAt(x, z)
        const tile = WorldDataManager.getBlockMap()[x]?.[z]
        const position = new Vector3(x, (tile?.height ?? 0) + .5, z)
        // Include subareas (settlement, camp) inside Frostmere Isle.
        const areas = WorldAreaManager.worldId === 1 ? WorldAreaManager.index.getChainAt(x, z) : undefined
        const usePrefab = requiresTreePrefab(species) || areas?.some(area => area.id === 1)
        const darkBark = (species === 'twisted' || species === 'autumn') && !!areas?.some(area => area.id === 3) // Greyvein Cemetery
        const prefabTurn = usePrefab ? Math.floor(variation.unit(0, 5) * 4) : undefined
        const snowy = !!tile?.snowed
        const count = usePrefab ? TREE_PREFAB_COUNT : TREE_VARIANT_COUNT
        const preferredSlot = Math.floor(variation.unit(0) * count)
        let variantSlot = preferredSlot
        if (previous && TREE_SPECIES_BY_TYPE.get(previous.type) === species && previous.variantSlot < count) variantSlot = previous.variantSlot
        else {
            nearbyVariantDistances.fill(Infinity)
            const reach = TREE_VARIANT_NEIGHBORHOOD
            this.collisionGrid.forEachInBounds(x - reach, z - reach, x + reach, z + reach, tree => {
                if (TREE_SPECIES_BY_TYPE.get(tree.type) !== species) return
                const distance = (tree.position.x - x) ** 2 + (tree.position.z - z) ** 2
                if (distance <= reach * reach) {
                    const slot = tree.variantSlot
                    nearbyVariantDistances[slot] = Math.min(nearbyVariantDistances[slot], distance)
                }
            })
            // Keep the choice for the lifetime of the tree. If all slots are used, repeat the farthest.
            for (let offset = 0; offset < count; offset++) {
                const slot = (preferredSlot + offset) % count
                if (nearbyVariantDistances[slot] > nearbyVariantDistances[variantSlot]) variantSlot = slot
                if (nearbyVariantDistances[variantSlot] === Infinity) break
            }
        }
        const variant = usePrefab ? worldTreePrefab(species, variantSlot, prefabTurn!, snowy, foliage, darkBark)
            : variants.get(species, variantSlot, foliage === defaultFoliage ? undefined : foliage)
        const visualSize = scale * WORLD_TREE_TYPES[species].scale
        const model = variant.models[Settings.detailLevel.name as TreeSurfaceDetail]
        const cameraReachSquared = (getTreeModelBounds(model).radius * visualSize + 6) ** 2
        const placement: TreePlacement = {id: nextId++, variant, position: position.clone(), size: visualSize, snow: 0,
            detail: 'LOW', fullBarkDetail: species === 'twisted'}
        // Both placements use the same terrain-adjusted position.
        const shadowPlacement: TreePlacement = {...placement, detail: 'SHADOW', shadowOnly: true}
        const snowFootprint = createTreeSnowFootprint(species, x, z, tile?.height ?? 0, variant.rootRadius * visualSize,
            variation.unit(0, 1), variation.unit(0, 2), variation.unit(0, 3))
        const tree: WorldTree = {type, level, scale, size, foliage, cameraReachSquared, position, visualHeight: variant.height * visualSize, variantSlot,
            placement, shadowPlacement, snowFootprint, prefabTurn, darkBark, snowy}
        trees.set(tileKey(x, z), tree)
        if (data.depleted) showStump(tree)
        const half = scale * .75 / 2
        this.collisionGrid.add(tree, x - half, z - half, x + half, z + half)
        return true
    },

    recountYPositions() {
        const map = WorldDataManager.getBlockMap()
        for (const tree of trees.values()) {
            const {position, snowFootprint, prefabTurn, placement} = tree
            const tile = map[position.x]?.[position.z]
            if (tile) {
                position.y = tile.height + .5
                snowFootprint.height = tile.height
                if (prefabTurn !== undefined && tree.snowy !== tile.snowed) {
                    tree.snowy = tile.snowed
                    const kind = TREE_SPECIES_BY_TYPE.get(tree.type)!
                    const variant = worldTreePrefab(kind, tree.variantSlot, prefabTurn, tree.snowy, tree.foliage, tree.darkBark)
                    if (placement.variant === variant) continue
                    placement.variant = tree.shadowPlacement.variant = variant
                    const model = variant.models[Settings.detailLevel.name as TreeSurfaceDetail]
                    tree.cameraReachSquared = (getTreeModelBounds(model).radius * placement.size + 6) ** 2
                    tree.cameraVisibility = undefined
                }
            }
        }
    },

    removeTrees(data: readonly {x: number, z: number}[]) {
        for (const {x, z} of data) this.removeTreeAt(x, z)
    },

    removeTreeAt(x: number, z: number) {
        const key = tileKey(x, z)
        const tree = trees.get(key)
        if (!tree) return
        if (previewTree === tree) {
            previewTree = null
            previewYOffset = 0
        }
        this.collisionGrid.remove(tree)
        pendingStumps.delete(tree)
        stumps.delete(tree)
        trees.delete(key)
    },

    clearWorld() {
        clearShrubPressure()
        trees.clear()
        pendingStumps.clear()
        stumps.clear()
        treeCameraViewport = undefined
        this.collisionGrid.clear()
        this.visibleTrees.length = 0
        placements.length = 0
        snowFootprints.length = 0
        this.snowRegion = undefined
        nextId = 0
        previewTree = null
        previewYOffset = 0
        renderer?.setRevealTargets(null)
        renderer?.rebuild(placements)
    },

    setPlacementYOffset(id: number, offset: number) {
        renderer?.setYOffset(id, offset)
    },

    renderStumps(sampleSurface?: (x: number, z: number) => number | undefined) {
        if (!stumps.size || !ViewportManager.viewPortInitialized) return
        const map = WorldDataManager.getBlockMap()
        for (const stump of stumps.values()) {
            const {x, y, z} = stump.position
            const tile = map[x]?.[z]
            if (!tile || !ViewportManager.isPointInVisibleMatrix(x, z, 2, y)) continue
            stump.renderPosition.y = sampleSurface?.(x, z) ?? tile.totalHeight
            stump.render()
        }
    },

    renderTrees(outdoor: boolean, shrubs: readonly Shrub[] = [],
        sampleSurface?: (x: number, z: number) => number | undefined) {
        this.visibleTrees.length = 0
        snowFootprints.length = 0
        this.snowRegion = undefined
        if (!renderer) return snowFootprints
        if (!ViewportManager.viewPortInitialized) {
            renderer.setRevealTargets(null)
            previewTree = null
            previewYOffset = 0
            if (placements.length) {
                placements.length = 0
                renderer.rebuild(placements)
            }
            return snowFootprints
        }

        placements.length = 0
        const map = WorldDataManager.getBlockMap()
        const detail = Settings.detailLevel.name as TreeSurfaceDetail
        const features = treeFeaturesByDetail[detail]
        const shadows = Settings.isShadowsEnabled()
        // Keep shrub buffer offsets stable when trees move between reveal batches.
        for (const shrub of shrubs) shrub.appendPlacements(placements, detail, shadows, sampleSurface)
        const treeSnowEnabled = outdoor && (features & TREE_SHADER.snow) !== 0
        const playerPosition = MyPlayer.myChar?.pos
        const camera = Renderer.camera
        const cullByCamera = camera != null && playerPosition != null
        if (cullByCamera) {
            const tileX = Math.round(playerPosition.x), tileY = Math.round(playerPosition.y), tileZ = Math.round(playerPosition.z)
            if (treeCameraViewport !== ViewportManager.visibilityMatrix || !treeCameraTile.equalsToFloats(tileX, tileY, tileZ)) {
                camera.getViewMatrix()
                camera.getProjectionMatrix()
                // Keep the same planes throughout a tile to avoid changing instance batches as the camera interpolates.
                treeCameraFrustum.update(camera.getTransformationMatrix(), Settings.isPhoneOrTablet() ? 3 : 2)
                treeCameraTile.set(tileX, tileY, tileZ)
                treeCameraPosition.copyFrom(camera.globalPosition)
                treeCameraViewport = ViewportManager.visibilityMatrix
                treeCameraRevision++
            }
        }
        const snowRegion = this.snowRegion = treeSnowEnabled && playerPosition
            ? treeSnowRegion(playerPosition.x, playerPosition.z, ViewportManager) : undefined
        for (const tree of trees.values()) {
            if (stumps.has(tree)) continue
            const {position: {x, y, z}, placement, shadowPlacement, snowFootprint} = tree
            const visibleTile = ViewportManager.isPointInVisibleMatrix(x, z, 2, y)
            // A nearby trunk can be outside the tile mask while the visible crown crosses the camera plane.
            const cameraCandidate = visibleTile || (cullByCamera && !Lights.indoor
                && (x - treeCameraPosition.x) ** 2 + (z - treeCameraPosition.z) ** 2 <= tree.cameraReachSquared)
            // The lowest sun angle is 28 degrees. Keep a margin for the crown and lower ground.
            const castsShadow = shadows && (visibleTile || (!Lights.indoor
                && ViewportManager.isPointNearVisibleBounds(x, z, tree.visualHeight * 2 + 4)))
            const showsSnowFootprint = !!snowRegion && treeSnowFootprintInRegion(snowFootprint, snowRegion)
            if (!cameraCandidate && !castsShadow && !showsSnowFootprint) continue
            const tile = map[x]?.[z]
            if (!tile) continue
            const groundType = outdoor ? treeGroundType(tile) : 0
            const snowAtBase = showsSnowFootprint && groundType > 0 && WorldRenderer.getSnowSurfaceHeight(x, z) !== undefined
            if (showsSnowFootprint && groundType) {
                snowFootprint.height = tile.height
                if (hasSnowNearTree(map, snowFootprint, snowAtBase, WorldRenderer.snowCoverMask, !!sampleSurface)) snowFootprints.push(snowFootprint)
            }
            if (cameraCandidate || castsShadow) {
                placement.position.y = (outdoor ? sampleSurface?.(x, z) ?? outdoorSurfaceHeight(tile) : tile.totalHeight) ?? tile.height
            }
            if (cameraCandidate) {
                const visibility = tree.cameraVisibility ??= {revision: 0, height: 0, detail, visible: true}
                if (cullByCamera && (visibility.revision !== treeCameraRevision
                    || visibility.height !== placement.position.y || visibility.detail !== detail)) {
                    visibility.revision = treeCameraRevision
                    visibility.height = placement.position.y
                    visibility.detail = detail
                    visibility.visible = treeCameraFrustum.intersects(placement.variant.models[detail], placement.position, placement.size)
                }
                if (!cullByCamera || visibility.visible) {
                    this.visibleTrees.push(tree)
                    placement.groundType = groundType
                    placement.snow = snowAtBase ? snowFootprint.rootSnow : 0
                    placement.detail = detail
                    placements.push(placement)
                }
            }
            if (castsShadow) placements.push(shadowPlacement)
        }
        renderer.setSurfaceDetail(detail, features)
        renderer.setShadowCasting(shadows)
        renderer.rebuild(placements)
        if (previewTree) renderer.setYOffset(previewTree.placement.id, previewYOffset)
        return snowFootprints
    },

    updateSelectionPreview(tile: {x: number, z: number} | null, time: number) {
        const target = tile ? this.getTreeAt(tile.x, tile.z) ?? null : null
        if (target !== previewTree) {
            if (previewTree) renderer?.setYOffset(previewTree.placement.id, 0)
            previewTree = target
            previewStartTime = time
        }
        if (target) {
            previewYOffset = (Math.sin((time - previewStartTime) * .008 - Math.PI / 2) + 1) * .175
            renderer?.setYOffset(target.placement.id, previewYOffset)
        } else {
            previewYOffset = 0
        }
    },

    getPointInTree(x: number, z: number, size: number): {x: number, z: number} | null {
        const tree = this.collisionGrid.findFirst(x, z, size, tree => {
            const half = (tree.scale * .75 + size) / 2
            return Math.abs(tree.position.x - x) < half && Math.abs(tree.position.z - z) < half
        })
        return tree ? {x: tree.position.x, z: tree.position.z} : null
    },

    getWoodcuttingTarget(pos: Vector3, maxDistance: number) {
        const maxDistanceSquared = maxDistance * maxDistance
        let closestDistanceSquared = Infinity
        let level: number | undefined
        // LumberJackingAction picks the first tree in X/Z order. HUD priority uses the nearest tree.
        for (let x = Math.ceil(pos.x - maxDistance); x <= pos.x + maxDistance; x++) {
            for (let z = Math.ceil(pos.z - maxDistance); z <= pos.z + maxDistance; z++) {
                const distance = (pos.x - x) ** 2 + (pos.z - z) ** 2
                if (distance > maxDistanceSquared) continue
                const tree = this.getTreeAt(x, z)
                if (!tree || stumps.has(tree) || pendingStumps.has(tree)) continue
                level ??= tree.level
                if (Vector3.DistanceSquared(tree.position, pos) <= maxDistanceSquared) {
                    closestDistanceSquared = Math.min(closestDistanceSquared, distance)
                }
            }
        }
        return level !== undefined && closestDistanceSquared < Infinity ? {level, closestDistanceSquared} : null
    },
}
