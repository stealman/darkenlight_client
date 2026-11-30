import type { CavernLayout } from '@/babylon/world/rockyCavernSurface'

interface WalkPoint {
    x: number
    z: number
}

type WalkHeight = (x: number, z: number) => number | undefined

function clearSegment(from: WalkPoint, to: WalkPoint, tiles: CavernLayout['tiles'], heightAt: WalkHeight) {
    const dx = to.x - from.x, dz = to.z - from.z
    const distance = Math.hypot(dx, dz)
    const steps = Math.max(1, Math.ceil(distance / 0.16))
    let previous = heightAt(from.x, from.z)
    let level = tiles[Math.round(from.x)]?.[Math.round(from.z)]
    if (previous === undefined || typeof level !== 'number') return false
    for (let i = 1; i <= steps; i++) {
        const x = from.x + dx * i / steps, z = from.z + dz * i / steps
        const nextLevel = tiles[Math.round(x)]?.[Math.round(z)]
        if (typeof nextLevel !== 'number' || Math.abs(nextLevel - level) >= 2) return false
        const height = heightAt(x, z)
        if (height === undefined || Math.abs(height - previous) > 0.05 + distance / steps) return false
        previous = height
        level = nextLevel
    }
    return true
}

const neighbors = [[1, 0], [0, 1], [-1, 0], [0, -1]]

export function findIndoorWalkPath(
    from: WalkPoint, to: WalkPoint, tiles: CavernLayout['tiles'], heightAt: WalkHeight,
) {
    const width = tiles.length, depth = tiles[0].length
    const canWalk = (start: WalkPoint, end: WalkPoint) => clearSegment(start, end, tiles, heightAt)
    if (canWalk(from, to)) return [to]
    const previous = new Int32Array(width * depth).fill(-2)
    const pending: number[] = []
    const enqueue = (x: number, z: number, start: WalkPoint, parent: number) => {
        if (x < 0 || z < 0 || x >= width || z >= depth) return
        const key = x * depth + z
        if (previous[key] !== -2 || !canWalk(start, {x, z})) return
        previous[key] = parent
        pending.push(key)
    }
    const startX = Math.round(from.x), startZ = Math.round(from.z)
    for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) enqueue(startX + dx, startZ + dz, from, -1)
    }
    const read = (key: number) => ({x: Math.floor(key / depth), z: key % depth})
    const endX = Math.round(to.x), endZ = Math.round(to.z)
    for (const key of pending) {
        const node = read(key)
        if (Math.abs(node.x - endX) <= 1 && Math.abs(node.z - endZ) <= 1 && canWalk(node, to)) {
            const route = [to]
            for (let cursor = key; cursor >= 0; cursor = previous[cursor]) route.push(read(cursor))
            route.reverse()
            const walk: WalkPoint[] = []
            let start = from
            for (let i = 0; i < route.length; i++) {
                while (i + 1 < route.length && canWalk(start, route[i + 1])) i++
                start = route[i]
                walk.push(start)
            }
            return walk
        }
        for (const [dx, dz] of neighbors) enqueue(node.x + dx, node.z + dz, node, key)
    }
    return []
}
