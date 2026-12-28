import {DEFAULT_CAVERN_RANDOMIZATION, normalizeCavernRandomization, type CavernRandomization} from '../../../../../server/darkenlight_server/src/world/cavernRandomization'
import {areaBounds, pointInArea, type WorldArea} from '../../../../../server/darkenlight_server/src/world/worldAreas'

export type CavernRandomizationConfig = {
    world: CavernRandomization
    areas: {points: readonly number[]; levels: CavernRandomization}[]
    key: string
    surfaceKey?: string
}

export function cavernRandomizationConfig(settings?: CavernRandomization, areas: readonly WorldArea[] = []): CavernRandomizationConfig | undefined {
    const world = normalizeCavernRandomization(settings)
    const overrides = areas.filter(area => area.cavernRandomization && area.environmentMap !== 'outdoor')
    const isDefault = (values: CavernRandomization) => Object.entries(DEFAULT_CAVERN_RANDOMIZATION)
        .every(([key, value]) => values[key as keyof CavernRandomization] === value)
    if (isDefault(world) && overrides.every(area => isDefault(area.cavernRandomization!))) return

    const byId = new Map(areas.map(area => [area.id, area]))
    const ordered = overrides.map(area => {
        let depth = 0
        for (let parent = area.parentId; parent !== undefined; parent = byId.get(parent)?.parentId) depth++
        return {area, depth}
    }).sort((a, b) => a.depth - b.depth || b.area.id - a.area.id)
        .map(({area}) => ({points: [...area.points], levels: normalizeCavernRandomization(area.cavernRandomization)}))
    const surfaceLevels = ({roughness, moisture, mist, debris}: CavernRandomization) => [roughness, moisture, mist, debris].join(',')
    const surface = surfaceLevels(world)
    const surfaces = ordered.map(({points, levels}) => ({points, levels: surfaceLevels(levels)}))
    // Keep an area's default levels when they mask a different parent or overlapping area.
    const differentAreas = surfaces.some(area => area.levels !== surface) ? surfaces : []
    const surfaceKey = surface !== surfaceLevels(DEFAULT_CAVERN_RANDOMIZATION) || differentAreas.length
        ? JSON.stringify([surface, differentAreas]) : undefined
    return {world, areas: ordered, key: JSON.stringify([world, ordered]), surfaceKey}
}

export function cavernLevelsAt(config: CavernRandomizationConfig | undefined, x: number, z: number) {
    if (!config) return DEFAULT_CAVERN_RANDOMIZATION
    for (let i = config.areas.length - 1; i >= 0; i--) {
        const area = config.areas[i]
        if (pointInArea(area.points, x, z)) return area.levels
    }
    return config.world
}

export function cavernWebLevelAt(config: CavernRandomizationConfig | undefined, x: number, z: number) {
    return cavernLevelsAt(config, x, z).webs
}

export function prepareCavernRandomization(config: CavernRandomizationConfig, width: number, depth: number, originX: number, originZ: number, padding: number) {
    if (!config.areas.length) return {
        at: (_x: number, _z: number) => config.world,
        blend: (_x: number, _z: number, key: 'roughness' | 'moisture') => config.world[key],
    }

    // Sample area boundaries once per tile. The continuous height and moisture
    // fields blend between tile centers so adjacent chunks share the same surface.
    const stride = depth + 2 * padding
    const indices = new Uint16Array((width + 2 * padding) * stride)
    const levels = [config.world]
    for (const {points, levels: values} of config.areas) {
        const index = levels.push(values) - 1
        const {minX, minZ, maxX, maxZ} = areaBounds(points)
        for (let x = Math.max(-padding, minX - originX); x <= Math.min(width + padding - 1, maxX - originX); x++) {
            for (let z = Math.max(-padding, minZ - originZ); z <= Math.min(depth + padding - 1, maxZ - originZ); z++) {
                if (pointInArea(points, x + originX, z + originZ)) indices[(x + padding) * stride + z + padding] = index
            }
        }
    }
    const at = (x: number, z: number) => x >= -padding && z >= -padding && x < width + padding && z < depth + padding
        ? levels[indices[(x + padding) * stride + z + padding]] : config.world
    const mix = (a: number, b: number, amount: number) => a + (b - a) * amount
    return {
        at,
        blend(x: number, z: number, key: 'roughness' | 'moisture') {
            const ix = Math.floor(x), iz = Math.floor(z)
            const a = mix(at(ix, iz)[key], at(ix + 1, iz)[key], x - ix)
            const b = mix(at(ix, iz + 1)[key], at(ix + 1, iz + 1)[key], x - ix)
            return mix(a, b, z - iz)
        },
    }
}
