import type {CavernBiome} from '@game/world/cavernTerrain'
import {buildCavernNormals, cavernRandom} from './cavernDecoration'

type Point = [side: number, height: number, depth: number]

type ArchwayWall = {
    x: number; z: number; floor: number; span: number; precision: number; alongX: boolean; biome: CavernBiome
    wallAt: (x: number, z: number) => boolean
    surfaceAt: (x: number, z: number) => number | undefined
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const sections = [-1, -0.5, 0, 0.5, 1]
const roofStations = [-0.88, -0.61, -0.31, 0, 0.31, 0.61, 0.88]

export function buildCavernArchwayWall({x, z, floor, span, precision, alongX, biome, wallAt, surfaceAt}: ArchwayWall) {
    const seed = Math.imul(x * 2, 839) + Math.imul(z * 2, 1543) + biome * 577
    const half = span * 0.5
    const roughness = (10 - precision) / 9
    const fracture = [1, 1.2, 0.62, 1][biome]
    const noise = (i: number, salt: number) => (cavernRandom(i, salt, seed) - 0.5) * 2
    const worldX = (side: number, depth: number) => x + (alongX ? side : depth)
    const worldZ = (side: number, depth: number) => z + (alongX ? depth : -side)
    const surfaceHeight = (side: number, depth: number) => surfaceAt(worldX(side, depth), worldZ(side, depth)) ?? floor
    const positions: number[] = [], indices: number[] = [], surface: number[] = []
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]

    const rim = (position: number): Point[] => {
        const depth = position * 0.62
        const jamb = (sign: number) => [-0.64, 0.61, 1.34, 1.97].map((height, i): Point => {
            const cut = roughness * fracture * (0.06 + Math.abs(noise(i + sign * 11, 391)) * 0.13)
            const side = sign * (half + 0.034 + cut)
            const lip = depth + noise(i + sign * 11, 371) * roughness * fracture * position * 0.10
            const base = Math.min(floor, surfaceHeight(side, lip)) - 0.64
            const breakHeight = i < 3 ? noise(i + sign * 11, 614) * roughness * fracture * 0.15 : 0
            return [side, i === 0 ? base : floor + height + breakHeight, lip]
        })
        const crown = roofStations.map((side, i): Point => {
            const uneven = noise(i, position < 0 ? 741 : 681) * roughness * fracture
            const height = 1.99 + Math.sqrt(1 - side * side) * 0.69
            return [side * half, floor + height + uneven * (i === 3 ? 0.075 : 0.15), depth + uneven * position * 0.11]
        })
        return [...jamb(-1), ...crown, ...jamb(1).reverse()]
    }

    const outside = (position: number, row: number): Point[] => {
        const depth = position * (0.96 + noise(row, 282) * 0.15)
        const end = (sign: number) => {
            for (const distance of [1.73, 1.37, 1.06, 0.79]) {
                const side = sign * (half + distance)
                if (!wallAt(worldX(side, depth), worldZ(side, depth))) continue
                const height = surfaceHeight(side, depth)
                if (height > floor + 0.18) return {side, base: Math.min(floor, height) - 0.72, crest: height - 0.18}
            }
            const side = sign * (half + 0.98)
            const ground = surfaceHeight(side, depth)
            return {side, base: Math.min(ground, floor) - 0.72, crest: Math.max(floor + 0.29, ground + 0.12)}
        }
        const wing = ({side, base, crest}: ReturnType<typeof end>) => [0, 0.37, 0.71, 1].map((t): Point =>
            [side, mix(base, crest, t), depth])
        const crown = roofStations.map((station, i): Point => {
            // The crest crosses the entire passage. Its ends settle into the native banks.
            const side = station * (half + 0.58)
            const height = 3.73 + noise(i, 523) * fracture * 0.32 + noise(i + row * 7, 592) * fracture * 0.18
            return [side, floor + height, depth * 0.66 + noise(i + row * 7, 562) * 0.10]
        })
        return [...wing(end(-1)), ...crown, ...wing(end(1)).reverse()]
    }

    const add = (points: Point[]) => points.map(([side, height, depth]) => {
        const index = positions.length / 3
        const point = [worldX(side, depth), height, worldZ(side, depth)]
        for (let axis = 0; axis < 3; axis++) {
            min[axis] = Math.min(min[axis], point[axis])
            max[axis] = Math.max(max[axis], point[axis])
        }
        positions.push(...point)
        surface.push(0, 0.20, 0, height < floor + 0.1 ? 0.53 : 0.09)
        return index
    })
    const stitch = (a: number[], b: number[], reverse: boolean) => {
        for (let i = 0; i < a.length - 1; i++) {
            const j = i + 1
            if (reverse) indices.push(a[i], b[j], a[j], a[i], b[i], b[j])
            else indices.push(a[i], a[j], b[j], a[i], b[j], b[i])
        }
    }

    const lips = sections.map(rim)
    const flanks = sections.map(outside)
    const tunnel = lips.map(add)
    const ridge = flanks.map(add)
    for (let i = 1; i < sections.length; i++) {
        stitch(tunnel[i - 1], tunnel[i], true)
        stitch(ridge[i - 1], ridge[i], false)
    }
    for (const row of [0, sections.length - 1]) {
        const sign = sections[row]
        const face = (t: number) => lips[row].map(([side, y, depth], i): Point => {
            const [outerSide, outerY, outerDepth] = flanks[row][i]
            const tip = i === 0 || i === lips[row].length - 1
            const bankSide = mix(side, outerSide, t)
            const slope = 0.41 - 0.13 * Math.max(0, y - floor)
            const bankDepth = mix(depth, outerDepth, t) + sign * (slope + noise(i + row * 7, 629) * fracture * 0.14) * Math.sin(t * Math.PI)
            const bankHeight = mix(y, outerY, t > 0.5 ? t + 0.10 : t)
            return [bankSide, tip ? Math.min(floor, surfaceHeight(bankSide, bankDepth)) - 0.59 : bankHeight, bankDepth]
        })
        const layers = [ridge[row], add(face(0.69)), add(face(0.33)), tunnel[row]]
        for (let i = 1; i < layers.length; i++) stitch(layers[i - 1], layers[i], sign < 0)
    }

    return {positions: new Float32Array(positions), normals: buildCavernNormals(positions, indices),
        surface: new Float32Array(surface), indices: new Uint16Array(indices), bounds: [...min, ...max], biome}
}
