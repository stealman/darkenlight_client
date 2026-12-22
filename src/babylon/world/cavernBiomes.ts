import {cavernRandom} from './cavernDecoration'
import type {CavernBiome} from '@game/world/cavernTerrain'
export type {CavernBiome} from '@game/world/cavernTerrain'

const darkStone = {atlas: 'dark-cavern', floorCracks: 1.09, wetness: 0.79, footDust: 0.38, iceGloss: 0}
const regularRelief = {wallRuggedness: 1, dropRuggedness: 0}

export const cavernBiomes = [
    {key: 'rocky-cavern', name: 'Rocky Cavern', ...regularRelief, ...darkStone},
    {key: 'dark-cavern', name: 'Dark Cavern', wallRuggedness: 1.28, dropRuggedness: 1, ...darkStone},
    {key: 'ice-cavern', name: 'Ice Cavern', atlas: 'ice-cavern', wallRuggedness: 0.35, dropRuggedness: 0, floorCracks: 0.55, wetness: 1.36, footDust: 0, iceGloss: 0.5},
    {key: 'limestone-cavern', name: 'Limestone Cavern', atlas: 'rocky-cavern', ...regularRelief, floorCracks: 1, wetness: 1, footDust: 1, iceGloss: 0},
] as const

export type CavernBiomeMap = readonly (readonly CavernBiome[])[]

const ease = (value: number) => value * value * (3 - 2 * value)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

function noise(x: number, z: number, seed: number) {
    const ix = Math.floor(x), iz = Math.floor(z)
    const u = ease(x - ix), v = ease(z - iz)
    return mix(mix(cavernRandom(ix, iz, seed), cavernRandom(ix + 1, iz, seed), u),
        mix(cavernRandom(ix, iz + 1, seed), cavernRandom(ix + 1, iz + 1, seed), u), v) - 0.5
}

export function prepareCavernBiomes(map: CavernBiomeMap | undefined, seed: number) {
    const width = map?.length ?? 0, depth = map?.[0]?.length ?? 0
    const first = map?.[0]?.[0] ?? 0
    const uniform = !map?.some(column => column.some(biome => biome !== first))
    // Three bytes fit exactly in a Float32 rock recipe. Rocky is the remaining weight.
    if (uniform) return () => first ? 255 << ((first - 1) * 8) : 0
    const stride = depth * 3
    const field = new Float32Array(width * stride)
    const at = (x: number, z: number) => Math.min(width - 1, Math.max(0, x)) * stride
        + Math.min(depth - 1, Math.max(0, z)) * 3
    for (let x = 0; x < width; x++) for (let z = 0; z < depth; z++) {
        let dark = 0, ice = 0, limestone = 0
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            const biome = map![Math.min(width - 1, Math.max(0, x + dx))][Math.min(depth - 1, Math.max(0, z + dz))]
            const weight = (dx === 0 ? 2 : 1) * (dz === 0 ? 2 : 1)
            if (biome === 1) dark += weight
            if (biome === 2) ice += weight
            if (biome === 3) limestone += weight
        }
        field[at(x, z)] = dark / 16
        field[at(x, z) + 1] = ice / 16
        field[at(x, z) + 2] = limestone / 16
    }
    return (x: number, z: number, y = 0) => {
        const u = x + noise(x * 0.33, z * 0.32 + y * 0.24, seed + 815) * 2.4
            + noise(x * 0.86 + y * 0.53, z * 0.87, seed + 823) * 0.86
        const v = z + noise(x * 0.34 + y * 0.31, z * 0.35, seed + 829) * 2.4
            + noise(x * 0.87, z * 0.86 + y * 0.47, seed + 839) * 0.86
        const ix = Math.floor(u), iz = Math.floor(v), fx = ease(u - ix), fz = ease(v - iz)
        const a = at(ix, iz), b = at(ix + 1, iz), c = at(ix, iz + 1), d = at(ix + 1, iz + 1)
        const dark = mix(mix(field[a], field[b], fx), mix(field[c], field[d], fx), fz)
        const ice = mix(mix(field[a + 1], field[b + 1], fx), mix(field[c + 1], field[d + 1], fx), fz)
        const limestone = mix(mix(field[a + 2], field[b + 2], fx), mix(field[c + 2], field[d + 2], fx), fz)
        const rocky = ease(Math.max(0, 1 - dark - ice - limestone)), darker = ease(dark), icy = ease(ice), lime = ease(limestone)
        const total = rocky + darker + icy + lime
        return Math.round(darker / total * 255) | (Math.round(icy / total * 255) << 8) | (Math.round(lime / total * 255) << 16)
    }
}

export function cavernBiomeVertices(positions: ArrayLike<number>, weights: ReturnType<typeof prepareCavernBiomes>) {
    const result = new Uint8Array(positions.length)
    for (let i = 0; i < positions.length; i += 3) {
        const value = weights(positions[i], positions[i + 2], positions[i + 1])
        result[i] = value & 255
        result[i + 1] = (value >>> 8) & 255
        result[i + 2] = value >>> 16
    }
    return result
}

export function cavernBiomeMask(weights: Uint8Array) {
    let mask = 0
    for (let i = 0; i < weights.length && mask !== 15; i += 3) {
        if (weights[i]) mask |= 2
        if (weights[i + 1]) mask |= 4
        if (weights[i + 2]) mask |= 8
        if (weights[i] + weights[i + 1] + weights[i + 2] < 255) mask |= 1
    }
    return mask || 1
}
