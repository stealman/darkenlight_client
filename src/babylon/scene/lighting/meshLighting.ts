import {
    AbstractMesh,
    DirectionalLight,
    Material,
    Mesh,
    PBRBaseMaterial,
    PrepareDefinesForFrameBoundValues,
    type Scene,
    ShadowGenerator,
    SpotLight,
    StandardMaterial,
    Vector3,
} from '@babylonjs/core'
import { Settings } from '@/settings/settings'
import {
    ACTOR_STATIC_LIGHT_LIMIT,
    ACTOR_STATIC_SHADOW_RANGE_FACTOR,
    FILTER_ACTOR_STATIC_SHADOW_CASTERS_BY_DISTANCE,
    STATIC_LIGHT_LIMITS,
} from '@/babylon/scene/lighting/lightConfig'
import type { StaticLightSlot } from '@/babylon/scene/lighting/lightTypes'
import { addPartyLighting } from '@/babylon/scene/lighting/partyLighting'
import { addImpactLighting } from '@/babylon/scene/lighting/impactLighting'
import { addStaticShaderLighting } from '@/babylon/scene/lighting/staticShaderLighting'
import { getActorStaticLightLimit, getStaticLightLimit, invalidateStaticShadowSlot } from '@/babylon/scene/lighting/staticLighting'

export type ActorStaticShadowRangeTest = (lightPosition: Vector3, lightRangeSquared: number) => boolean

export interface MeshLightingHost {
    shadow: ShadowGenerator
    sunLight: DirectionalLight
    personalLight: SpotLight
    personalShadow: ShadowGenerator
    staticShadowGenerators: ShadowGenerator[]
    staticLightSlots: StaticLightSlot[]
    sharedLightMeshes: Map<AbstractMesh, number | undefined>
    actorLightMeshes: Set<AbstractMesh>
    actorStaticShadowCasters: Set<AbstractMesh>
    unfilteredActorStaticShadowCasters: Set<AbstractMesh>
    actorStaticShadowRangeTests: WeakMap<AbstractMesh, ActorStaticShadowRangeTest>
    filteredStaticShadowCasters: Set<AbstractMesh>
    filteredPersonalShadowCasters: Set<AbstractMesh>
    activePersonalShadowCasters: Set<AbstractMesh>
    shadowCasterRangeTests: WeakMap<AbstractMesh, ActorStaticShadowRangeTest>
    actorMaterialWarmups: WeakMap<Material, Promise<void>>
    localPlayerLightWarmups: WeakMap<Material, Promise<void>>
    localPlayerLightWarmingMeshes: Set<AbstractMesh>
    indoor: boolean
}

export function resetMeshLighting(host: MeshLightingHost) {
    // Recreate the collections so initialization also works when Vite HMR
    // reuses a Lights singleton created before a newly added field existed.
    host.sharedLightMeshes = new Map<AbstractMesh, number | undefined>()
    host.actorLightMeshes = new Set<AbstractMesh>()
    host.actorStaticShadowCasters = new Set<AbstractMesh>()
    host.unfilteredActorStaticShadowCasters = new Set<AbstractMesh>()
    host.actorStaticShadowRangeTests = new WeakMap<AbstractMesh, ActorStaticShadowRangeTest>()
    host.filteredStaticShadowCasters = new Set<AbstractMesh>()
    host.filteredPersonalShadowCasters = new Set<AbstractMesh>()
    host.activePersonalShadowCasters = new Set<AbstractMesh>()
    host.shadowCasterRangeTests = new WeakMap<AbstractMesh, ActorStaticShadowRangeTest>()
    host.actorMaterialWarmups = new WeakMap<Material, Promise<void>>()
    host.localPlayerLightWarmups = new WeakMap<Material, Promise<void>>()
    host.localPlayerLightWarmingMeshes = new Set<AbstractMesh>()
}

export function registerSharedLightMesh(host: MeshLightingHost, mesh: AbstractMesh, staticLightLimit?: number) {
    addPartyLighting(mesh.material)
    addImpactLighting(mesh.material)
    addStaticShaderLighting(mesh.material)
    const capacity = (staticLightLimit ?? STATIC_LIGHT_LIMITS[Settings.detailLevel.level - 1]) + 2
    ensureMaterialLightCapacity(mesh, capacity, staticLightLimit !== undefined)
    host.sharedLightMeshes.set(mesh, staticLightLimit)
    updateSharedLightMesh(host, mesh)
}

export function unregisterSharedLightMesh(host: MeshLightingHost, mesh: AbstractMesh) {
    host.sharedLightMeshes.delete(mesh)
}

export function updateSharedLightMeshes(host: MeshLightingHost) {
    host.sharedLightMeshes.forEach((_limit, mesh) => {
        if (mesh.isDisposed()) {
            host.sharedLightMeshes.delete(mesh)
            return
        }
        updateSharedLightMesh(host, mesh)
    })
}

export function updateSharedLightMesh(host: MeshLightingHost, mesh: AbstractMesh) {
    // Keep one immutable light layout for the whole outdoor cycle. Inactive
    // lights stay in the layout at zero intensity to avoid shader recompiles.
    const staticLightLimit = getStaticLightLimit(host)
    const meshLimit = host.sharedLightMeshes.get(mesh) ?? staticLightLimit
    const staticLights = host.staticLightSlots
        .slice(0, Math.min(staticLightLimit, meshLimit))
        .map(slot => slot.light)
    const selectedLights: Array<DirectionalLight | SpotLight> = host.indoor
        ? [host.personalLight, ...staticLights]
        : [host.sunLight, host.personalLight, ...staticLights]
    const currentLights = mesh.lightSources

    if (sameLights(currentLights, selectedLights)) {
        return
    }
    mesh._lightSources = selectedLights
    mesh._markSubMeshesAsLightDirty()
}

export function registerActorLightMesh(host: MeshLightingHost, mesh: AbstractMesh) {
    addPartyLighting(mesh.material)
    addImpactLighting(mesh.material)
    addStaticShaderLighting(mesh.material)
    ensureMaterialLightCapacity(mesh, ACTOR_STATIC_LIGHT_LIMIT + 1)
    host.actorLightMeshes.add(mesh)
    updateActorLightMesh(host, mesh)
}

export function unregisterActorLightMesh(host: MeshLightingHost, mesh: AbstractMesh) {
    host.actorLightMeshes.delete(mesh)
}

export function supportsParallelShaderCompilation(host: MeshLightingHost): boolean {
    return host.sunLight.getScene().getEngine().getCaps().parallelShaderCompile != null
}

export function warmActorMaterial(host: MeshLightingHost, mesh: AbstractMesh): Promise<void> {
    const material = mesh.material
    if (material == null || !supportsParallelShaderCompilation(host)) {
        return Promise.resolve()
    }

    const existingWarmup = host.actorMaterialWarmups.get(material)
    if (existingWarmup != null) {
        return existingWarmup
    }

    const warmup = compileActorLightVariants(host, mesh, material)
        .catch(error => {
            console.warn('Monster light shader warm-up failed', error)
        })
    host.actorMaterialWarmups.set(material, warmup)
    return warmup
}

export function updateActorLightMeshes(host: MeshLightingHost) {
    host.actorLightMeshes.forEach(mesh => {
        if (mesh.isDisposed()) {
            host.actorLightMeshes.delete(mesh)
            return
        }
        if (mesh.isEnabled()) {
            updateActorLightMesh(host, mesh)
        }
    })
}

// Reused only during this synchronous selection pass; meshes retain their own
// light arrays when the selection actually changes.
const nearestActorSlots: StaticLightSlot[] = []
const nearestActorDistances: number[] = []
const actorLightSelection: Array<DirectionalLight | SpotLight> = []

export function updateActorLightMesh(host: MeshLightingHost, mesh: AbstractMesh) {
    if (host.localPlayerLightWarmingMeshes.has(mesh)) {
        return
    }
    // Equipping a wardrobe swaps the material on an already registered mesh.
    if (mesh.material) reuseReadyShader(mesh.material)
    const meshPosition = mesh.getAbsolutePosition()
    const staticLightLimit = getActorStaticLightLimit(host)
    const availableCount = Math.min(host.staticLightSlots.length, getStaticLightLimit(host))
    nearestActorSlots.length = 0
    nearestActorDistances.length = 0
    for (let index = 0; index < availableCount && staticLightLimit > 0; index++) {
        const slot = host.staticLightSlots[index]
        if (slot.source == null) continue
        const distance = Vector3.DistanceSquared(slot.light.position, meshPosition)
        if (distance > slot.light.range * slot.light.range) continue
        let insertion = nearestActorSlots.length
        while (insertion > 0 && distance < nearestActorDistances[insertion - 1]) insertion--
        if (insertion >= staticLightLimit) continue
        const last = Math.min(nearestActorSlots.length, staticLightLimit - 1)
        for (let offset = last; offset > insertion; offset--) {
            nearestActorSlots[offset] = nearestActorSlots[offset - 1]
            nearestActorDistances[offset] = nearestActorDistances[offset - 1]
        }
        nearestActorSlots[insertion] = slot
        nearestActorDistances[insertion] = distance
    }
    // Pad with inert slots so nearest-source changes preserve shader shape.
    for (let index = 0; index < availableCount && nearestActorSlots.length < staticLightLimit; index++) {
        const slot = host.staticLightSlots[index]
        if (!nearestActorSlots.includes(slot)) nearestActorSlots.push(slot)
    }
    const selectedLights = actorLightSelection
    selectedLights.length = 0
    if (!host.indoor) selectedLights.push(host.sunLight)
    selectedLights.push(host.personalLight)
    for (const slot of nearestActorSlots) selectedLights.push(slot.light)
    const currentLights = mesh.lightSources
    const changed = !sameLights(currentLights, selectedLights)
    if (changed) mesh._lightSources = selectedLights.slice()
    nearestActorSlots.length = 0
    nearestActorDistances.length = 0
    selectedLights.length = 0
    if (changed) mesh._markSubMeshesAsLightDirty()
}

export function warmLocalPlayerLightMaterial(host: MeshLightingHost, mesh: AbstractMesh): Promise<void> {
    const material = mesh.material
    if (material == null) {
        return Promise.resolve()
    }
    const existingWarmup = host.localPlayerLightWarmups.get(material)
    if (existingWarmup != null) {
        return existingWarmup
    }

    const warmup = compileActorLightVariants(host, mesh, material)
        .catch(error => {
            console.warn('Local player light shader warm-up failed', error)
        })
    host.localPlayerLightWarmups.set(material, warmup)
    return warmup
}

export async function compileActorLightVariants(host: MeshLightingHost, mesh: AbstractMesh, material: Material) {
    if (mesh.isDisposed() || mesh.material !== material) {
        return
    }

    const originalLightSources = mesh.lightSources.slice()
    ensureMaterialLightCapacity(mesh, ACTOR_STATIC_LIGHT_LIMIT + 1)
    const staticLights = host.staticLightSlots.slice(0, getActorStaticLightLimit(host)).map(slot => slot.light)
    const variants: Array<Array<DirectionalLight | SpotLight>> = [host.indoor
        ? [host.personalLight, ...staticLights]
        : [host.sunLight, host.personalLight, ...staticLights]]
    host.localPlayerLightWarmingMeshes.add(mesh)
    try {
        for (const variant of variants) {
            mesh._lightSources = variant
            mesh._markSubMeshesAsLightDirty()
            await material.forceCompilationAsync(mesh)
        }
    } finally {
        mesh._lightSources = originalLightSources
        mesh._markSubMeshesAsLightDirty()
        host.localPlayerLightWarmingMeshes.delete(mesh)
        if (host.actorLightMeshes.has(mesh) && !mesh.isDisposed()) {
            updateActorLightMesh(host, mesh)
        }
    }
}

export async function warmUpVisibleShaders(scene: Scene, onProgress?: (completed: number, total: number) => void,
    whileWaiting?: () => void) {
    // Scene.whenReadyAsync also compiles every disabled prefab and empty
    // batch. Use the camera selection made by the preceding draw instead.
    const active = scene.getActiveMeshes()
    const pending: (() => boolean)[] = []
    for (let i = 0; i < active.length; i++) {
        const mesh = active.data[i]
        if (mesh.material) reuseReadyShader(mesh.material)
        if (mesh.material?.needDepthPrePass && mesh instanceof Mesh) separateDepthVariant(mesh)
        pending.push(() => mesh.isDisposed() || !mesh.isEnabled() || mesh.isReady(true))
    }
    await waitForShaderPasses(pending, 'visible', onProgress, whileWaiting)
}

export async function warmUpShadowCasterShaders(host: MeshLightingHost) {
    const engine = host.sunLight.getScene().getEngine()
    const staticCasters = [...host.filteredStaticShadowCasters, ...host.actorStaticShadowCasters,
        ...host.unfilteredActorStaticShadowCasters]
    const targets = [
        {generator: host.shadow, candidates: []},
        {generator: host.personalShadow, candidates: host.filteredPersonalShadowCasters},
        ...host.staticShadowGenerators.map(generator => ({generator, candidates: staticCasters})),
    ]
    const pending: (() => boolean)[] = []
    for (const {generator, candidates} of targets) {
        const map = generator.getShadowMap()
        if (!map) continue
        const meshes = new Set(map.renderList)
        for (const mesh of candidates) {
            meshes.add(mesh)
            for (const child of mesh.getChildMeshes()) meshes.add(child)
        }
        for (const mesh of meshes) {
            if (!(mesh instanceof Mesh) || !mesh.geometry || mesh.isDisposed() || !mesh.isEnabled()) continue
            for (const subMesh of mesh.subMeshes) {
                const material = subMesh.getMaterial()
                if (!material) continue
                const transparent = material.needAlphaBlendingForMesh(mesh)
                if (transparent && !generator.transparencyShadow) continue
                pending.push(() => {
                    if (mesh.isDisposed() || !mesh.isEnabled()) return true
                    // A retained thin-instance buffer can be empty at the spawn point.
                    // Compile with the draw layout it uses when populated.
                    const count = mesh.thinInstanceCount
                    if (count === 0 && mesh.getVertexBuffer('world0') && engine.getCaps().instancedArrays) {
                        mesh.thinInstanceCount = 1
                    }
                    const previousPass = engine.currentRenderPassId
                    const colorWrite = engine.getColorWrite()
                    engine.currentRenderPassId = map.renderPassId
                    try {
                        // Enter readiness checks with the same state as the actual shadow pass.
                        if (generator.usePercentageCloserFiltering) engine.setColorWrite(false)
                        const instanced = engine.getCaps().instancedArrays && (mesh.hasThinInstances || mesh.instances.length > 0)
                        return generator.isReady(subMesh, instanced, transparent)
                    } finally {
                        if (generator.usePercentageCloserFiltering) engine.setColorWrite(colorWrite)
                        engine.currentRenderPassId = previousPass
                        if (mesh.thinInstanceCount !== count) mesh.thinInstanceCount = count
                    }
                })
            }
        }
    }
    await waitForShaderPasses(pending, 'shadow caster')
}

async function waitForShaderPasses(pending: (() => boolean)[], label: string,
    onProgress?: (completed: number, total: number) => void, whileWaiting?: () => void) {
    const deadline = performance.now() + (label === 'visible' ? 60_000 : 10_000)
    let waiting = pending
    while (waiting.length > 0) {
        const before = waiting.length
        waiting = waiting.filter(check => !check())
        if (before !== waiting.length) onProgress?.(pending.length - waiting.length, pending.length)
        if (!waiting.length) return
        if (performance.now() >= deadline) {
            console.warn(`Timed out warming ${waiting.length} ${label} shader passes`)
            return
        }
        whileWaiting?.()
        await new Promise(resolve => setTimeout(resolve, 16))
    }
}

export function addShadowCaster(host: MeshLightingHost, mesh: Mesh | AbstractMesh, castPersonalShadow: boolean = true, castStaticShadow: boolean = false, castOutdoorStaticShadow: boolean = false, filterActorStaticShadowByDistance: boolean = true, actorStaticShadowRangeTest?: ActorStaticShadowRangeTest, filterPersonalShadowByDistance: boolean = castOutdoorStaticShadow, castSunShadow: boolean = true) {
    if (!Settings.isShadowsEnabled()) {
        return
    }
    if (castSunShadow) {
        host.shadow.addShadowCaster(mesh)
    }
    if (actorStaticShadowRangeTest != null) {
        host.shadowCasterRangeTests.set(mesh, actorStaticShadowRangeTest)
    }
    if (castPersonalShadow) {
        if (filterPersonalShadowByDistance || (castStaticShadow && shouldFilterStaticShadowCaster(mesh))) {
            host.filteredPersonalShadowCasters.add(mesh)
        } else {
            host.personalShadow.addShadowCaster(mesh)
        }
    }
    if (castStaticShadow) {
        if (shouldFilterStaticShadowCaster(mesh)) {
            host.filteredStaticShadowCasters.add(mesh)
        } else {
            host.staticShadowGenerators.forEach(shadow => shadow.addShadowCaster(mesh))
        }
    }
    if (castOutdoorStaticShadow) {
        const casters = filterActorStaticShadowByDistance
            ? host.actorStaticShadowCasters
            : host.unfilteredActorStaticShadowCasters
        casters.add(mesh)
        if (actorStaticShadowRangeTest != null) {
            host.actorStaticShadowRangeTests.set(mesh, actorStaticShadowRangeTest)
        }
    }
    updateActorStaticShadowCasters(host)
}

export function removeShadowCaster(host: MeshLightingHost, mesh: Mesh | AbstractMesh, castPersonalShadow: boolean = true, castStaticShadow: boolean = false, castOutdoorStaticShadow: boolean = false) {
    if (!Settings.isShadowsEnabled()) {
        return
    }
    host.shadow.removeShadowCaster(mesh)
    if (castPersonalShadow) {
        host.personalShadow.removeShadowCaster(mesh)
    }
    if (castStaticShadow) {
        host.staticShadowGenerators.forEach(shadow => shadow.removeShadowCaster(mesh))
    }
    if (castOutdoorStaticShadow) {
        host.actorStaticShadowCasters.delete(mesh)
        host.unfilteredActorStaticShadowCasters.delete(mesh)
        host.actorStaticShadowRangeTests.delete(mesh)
        host.staticLightSlots.forEach(slot => setActorStaticShadowCaster(slot, mesh, false))
    }
    host.filteredStaticShadowCasters.delete(mesh)
    host.filteredPersonalShadowCasters.delete(mesh)
    host.shadowCasterRangeTests.delete(mesh)
    setPersonalShadowCaster(host, mesh, false)
    host.staticLightSlots.forEach(slot => setStaticShadowCaster(slot, mesh, false))
}

export function updateActorStaticShadowCasters(host: MeshLightingHost) {
    if (!Settings.isShadowsEnabled()) {
        return
    }
    updatePersonalShadowCasters(host)
    if (host.staticShadowGenerators.length === 0) {
        return
    }
    for (const slot of host.staticLightSlots) {
        updateStaticShadowCastersForSlot(host, slot)
        const slotCastsActorShadows = staticLightSlotCastsActorShadows(host, slot)
        if (!slotCastsActorShadows) {
            for (const mesh of host.actorStaticShadowCasters) {
                setActorStaticShadowCaster(slot, mesh, false)
            }
            for (const mesh of host.unfilteredActorStaticShadowCasters) {
                setActorStaticShadowCaster(slot, mesh, false)
            }
            continue
        }

        const lightPosition = slot.light.position
        // At the outer edge of a light's visual range its contribution is too
        // weak to justify redrawing an actor shadow every frame.
        const actorShadowRange = slot.light.range * ACTOR_STATIC_SHADOW_RANGE_FACTOR
        const lightRangeSquared = actorShadowRange * actorShadowRange

        for (const mesh of host.actorStaticShadowCasters) {
            if (mesh.isDisposed() || !mesh.isEnabled()) {
                setActorStaticShadowCaster(slot, mesh, false)
                continue
            }
            if (!FILTER_ACTOR_STATIC_SHADOW_CASTERS_BY_DISTANCE) {
                setActorStaticShadowCaster(slot, mesh, true)
                continue
            }
            const rangeTest = host.actorStaticShadowRangeTests.get(mesh)
            let inRange: boolean
            if (rangeTest != null) {
                inRange = rangeTest(lightPosition, lightRangeSquared)
            } else {
                const meshPosition = mesh.getAbsolutePosition()
                const dx = meshPosition.x - lightPosition.x
                const dy = meshPosition.y - lightPosition.y
                const dz = meshPosition.z - lightPosition.z
                inRange = ((dx * dx) + (dy * dy) + (dz * dz)) <= lightRangeSquared
            }
            setActorStaticShadowCaster(slot, mesh, inRange)
        }

        for (const mesh of host.unfilteredActorStaticShadowCasters) {
            setActorStaticShadowCaster(slot, mesh, !mesh.isDisposed() && mesh.isEnabled())
        }
    }
}

function updatePersonalShadowCasters(host: MeshLightingHost) {
    // The light follows the player. Resolve its world position before filtering by distance.
    host.personalLight.computeTransformedInformation()
    const lightPosition = host.personalLight.getAbsolutePosition()
    const lightRangeSquared = host.personalLight.range * host.personalLight.range
    for (const mesh of host.filteredPersonalShadowCasters) {
        const enabled = !mesh.isDisposed()
            && mesh.isEnabled()
            && isMeshInLightRange(host.shadowCasterRangeTests.get(mesh), mesh, lightPosition, lightRangeSquared)
        setPersonalShadowCaster(host, mesh, enabled)
    }
}

function updateStaticShadowCastersForSlot(host: MeshLightingHost, slot: StaticLightSlot) {
    const enabled = staticLightSlotCastsStaticShadows(slot)
    const lightPosition = slot.light.position
    const lightRangeSquared = slot.light.range * slot.light.range
    for (const mesh of host.filteredStaticShadowCasters) {
        const inRange = enabled
            && !mesh.isDisposed()
            && mesh.isEnabled()
            && isMeshInLightRange(host.shadowCasterRangeTests.get(mesh), mesh, lightPosition, lightRangeSquared)
        setStaticShadowCaster(slot, mesh, inRange)
    }
}

function isMeshInLightRange(rangeTest: ActorStaticShadowRangeTest | undefined, mesh: AbstractMesh, lightPosition: Vector3, lightRangeSquared: number): boolean {
    if (rangeTest != null) {
        return rangeTest(lightPosition, lightRangeSquared)
    }
    const meshPosition = mesh.getAbsolutePosition()
    const dx = meshPosition.x - lightPosition.x
    const dy = meshPosition.y - lightPosition.y
    const dz = meshPosition.z - lightPosition.z
    return ((dx * dx) + (dy * dy) + (dz * dz)) <= lightRangeSquared
}

export function isShadowCasterBoundsInRange(mesh: AbstractMesh, position: Vector3, rangeSquared: number) {
    const {minimumWorld: min, maximumWorld: max} = mesh.getBoundingInfo().boundingBox
    const dx = Math.max(min.x - position.x, position.x - max.x, 0)
    const dy = Math.max(min.y - position.y, position.y - max.y, 0)
    const dz = Math.max(min.z - position.z, position.z - max.z, 0)
    return dx * dx + dy * dy + dz * dz <= rangeSquared
}

function setPersonalShadowCaster(host: MeshLightingHost, mesh: AbstractMesh, enabled: boolean) {
    if (enabled === host.activePersonalShadowCasters.has(mesh)) {
        return
    }
    if (enabled) {
        host.activePersonalShadowCasters.add(mesh)
        host.personalShadow.addShadowCaster(mesh)
    } else {
        host.activePersonalShadowCasters.delete(mesh)
        host.personalShadow.removeShadowCaster(mesh)
    }
    if (host.personalShadow.getDarkness() < 1) host.personalShadow.getShadowMap()?.resetRefreshCounter()
}

function setStaticShadowCaster(slot: StaticLightSlot, mesh: AbstractMesh, enabled: boolean) {
    if (enabled === slot.staticShadowCasters.has(mesh)) {
        return
    }
    if (enabled) {
        slot.staticShadowCasters.add(mesh)
        slot.standardShadow?.addShadowCaster(mesh)
        slot.largeCampfireShadow?.addShadowCaster(mesh)
    } else {
        slot.staticShadowCasters.delete(mesh)
        slot.standardShadow?.removeShadowCaster(mesh)
        slot.largeCampfireShadow?.removeShadowCaster(mesh)
    }
    invalidateStaticShadowSlot(slot)
}

function setActorStaticShadowCaster(slot: StaticLightSlot, mesh: AbstractMesh, enabled: boolean) {
    if (enabled === slot.actorShadowCasters.has(mesh)) {
        return
    }
    if (enabled) {
        slot.actorShadowCasters.add(mesh)
        slot.standardShadow?.addShadowCaster(mesh)
        slot.largeCampfireShadow?.addShadowCaster(mesh)
    } else {
        slot.actorShadowCasters.delete(mesh)
        slot.standardShadow?.removeShadowCaster(mesh)
        slot.largeCampfireShadow?.removeShadowCaster(mesh)
    }
    // Both generator render lists stay synchronized, but only the currently
    // selected map needs rendering. A later generator switch invalidates its
    // newly selected map separately.
    invalidateStaticShadowSlot(slot)
}

function staticLightSlotCastsActorShadows(host: MeshLightingHost, slot: StaticLightSlot): boolean {
    return Settings.isDetalLevelHigh()
        && slot.shadow != null
        && slot.light.shadowEnabled
        && slot.shadowActive
        && slot.source != null
        && slot.source.profile.castsShadows !== false
        && (!host.indoor || slot.source.profile.castsActorShadows === true)
}

function staticLightSlotCastsStaticShadows(slot: StaticLightSlot): boolean {
    return slot.shadow != null
        && slot.light.shadowEnabled
        && slot.shadowActive
        && slot.source != null
        && slot.source.profile.castsShadows !== false
}

function shouldFilterStaticShadowCaster(mesh: AbstractMesh): boolean {
    return mesh.doNotSyncBoundingInfo !== true && mesh.alwaysSelectAsActiveMesh !== true
}

export function pruneDisposedMeshReferences(host: MeshLightingHost) {
    host.sharedLightMeshes.forEach((_limit, mesh) => {
        if (mesh.isDisposed()) {
            host.sharedLightMeshes.delete(mesh)
        }
    })
    host.actorLightMeshes.forEach(mesh => {
        if (mesh.isDisposed()) {
            host.actorLightMeshes.delete(mesh)
        }
    })
    host.actorStaticShadowCasters.forEach(mesh => {
        if (mesh.isDisposed()) {
            host.actorStaticShadowCasters.delete(mesh)
        }
    })
    host.unfilteredActorStaticShadowCasters.forEach(mesh => {
        if (mesh.isDisposed()) {
            host.unfilteredActorStaticShadowCasters.delete(mesh)
        }
    })
    host.filteredStaticShadowCasters.forEach(mesh => {
        if (mesh.isDisposed()) host.filteredStaticShadowCasters.delete(mesh)
    })
    host.filteredPersonalShadowCasters.forEach(mesh => {
        if (mesh.isDisposed()) {
            host.filteredPersonalShadowCasters.delete(mesh)
            host.activePersonalShadowCasters.delete(mesh)
        }
    })
    host.staticLightSlots.forEach(slot => {
        slot.actorShadowCasters.forEach(mesh => {
            if (mesh.isDisposed()) {
                slot.actorShadowCasters.delete(mesh)
            }
        })
        slot.staticShadowCasters.forEach(mesh => {
            if (mesh.isDisposed()) {
                slot.staticShadowCasters.delete(mesh)
            }
        })
    })

    if (!Settings.isShadowsEnabled()) {
        return
    }
    const generators = [host.shadow, host.personalShadow, ...host.staticShadowGenerators]
    generators.forEach(generator => {
        if (generator == null || typeof generator.getShadowMap !== 'function') {
            return
        }
        const renderList = generator.getShadowMap()?.renderList
        if (renderList == null) {
            return
        }
        for (let index = renderList.length - 1; index >= 0; index--) {
            if (renderList[index].isDisposed()) {
                renderList.splice(index, 1)
            }
        }
    })
}

const preparedMaterials = new WeakSet<Material>()
const depthMeshes = new WeakSet<AbstractMesh>()
const depthPasses = new WeakMap<Scene, number>()

// Babylon normally shares the camera draw wrapper between depth and color.
// Transparent batches with a depth prepass would replace their compiled variant
// twice per frame. Keep both in the submesh's own cache so dirtiness and disposal
// still apply to both. Shadow renders have their own wrappers.
function separateDepthVariant(mesh: Mesh) {
    if (depthMeshes.has(mesh)) return
    depthMeshes.add(mesh)
    const scene = mesh.getScene()
    const engine = scene.getEngine()
    let pass = depthPasses.get(scene)
    if (pass == null) {
        const id = engine.createRenderPassId('World depth prepass')
        scene.onDisposeObservable.addOnce(() => engine.releaseRenderPassId(id))
        pass = id
        depthPasses.set(scene, id)
    }
    const render = mesh.render
    mesh.render = function(sub, alpha, replacement) {
        if (engine.getColorWrite() || engine.currentRenderPassId !== scene.activeCamera?.renderPassId
            || sub._drawWrapperOverride || !this.material?.needDepthPrePass) return render.call(this, sub, alpha, replacement)
        sub._setMainDrawWrapperOverride(sub._getDrawWrapper(pass, true)!)
        try {
            return render.call(this, sub, alpha, replacement)
        } finally {
            sub._setMainDrawWrapperOverride(null)
        }
    }
}

// Moving the camera rebuilds the visible list, but doesn't change shader
// variants. New submeshes and material or light changes still take the full path.
function reuseReadyShader(material: Material) {
    if (preparedMaterials.has(material) || !(material instanceof PBRBaseMaterial || material instanceof StandardMaterial)) return
    preparedMaterials.add(material)
    const scene = material.getScene()
    const engine = scene.getEngine()
    // Babylon numbers active samplers in list order. Keep shared shadow
    // maps first so changing a material's albedo/normal maps doesn't move
    // every shadow texture to a different WebGL unit.
    const resolve = material.customShaderNameResolve
    material.customShaderNameResolve = function(name, uniforms, blocks, samplers, defines, attributes, options) {
        const shader = resolve?.call(this, name, uniforms, blocks, samplers, defines, attributes, options) ?? name
        samplers.sort((a, b) => Number(b.startsWith('shadowTexture')) - Number(a.startsWith('shadowTexture')))
        return shader
    }
    const check = material.isReadyForSubMesh
    material.isReadyForSubMesh = function(mesh, subMesh, useInstances = false) {
        const wrapper = subMesh._drawWrapper
        const defines = wrapper.defines
        const camera = scene.activeCamera
        // A standalone shadow wrapper asks for its own base material before
        // applying the shadow-specific defines. Only reuse that known variant.
        const main = camera && engine.currentRenderPassId === camera.renderPassId
        const shadow = !main && subMesh.getMaterial()?.shadowDepthWrapper
        if (camera && !camera.outputRenderTarget
            && (main || (shadow && shadow.standalone && shadow.baseMaterial === this && !subMesh._drawWrapperOverride))
            && (!this.checkReadyOnEveryCall || (main && this.needDepthPrePass && depthMeshes.has(mesh)))
            && defines && typeof defines !== 'string' && !defines.isDirty
            && wrapper._wasPreviouslyReady && wrapper.materialContext === this._materialContext
            && wrapper.effect?.isReady() && !defines.MULTIVIEW && !scene.useOrderIndependentTransparency) {
            // Babylon checks these even when no dirty flag was raised (notably
            // depth-only passes, clip planes and changing thin instance counts).
            PrepareDefinesForFrameBoundValues(scene, engine, this, defines, useInstances, null, subMesh.getRenderingMesh().hasThinInstances)
            if (!defines.isDirty) return true
        }
        return check.call(this, mesh, subMesh, useInstances)
    }
}

function ensureMaterialLightCapacity(mesh: AbstractMesh, requiredCapacity: number, exact = false) {
    const material = mesh.material as (Material & {maxSimultaneousLights?: number}) | null
    if (material == null || !('maxSimultaneousLights' in material)) {
        return
    }
    reuseReadyShader(material)
    if (material.needDepthPrePass && mesh instanceof Mesh) separateDepthVariant(mesh)
    const current = material.maxSimultaneousLights ?? 0
    if (exact ? current !== requiredCapacity : current < requiredCapacity) {
        material.maxSimultaneousLights = requiredCapacity
    }
}

export function sameLights(current: readonly unknown[], selected: readonly unknown[]): boolean {
    if (current.length !== selected.length) return false
    for (let i = 0; i < current.length; i++) {
        if (current[i] !== selected[i]) return false
    }
    return true
}
