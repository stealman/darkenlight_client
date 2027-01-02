import { Vector3 } from '@babylonjs/core'
import type { Attackable } from '@/GameManager'
import { Utils } from '@/utils/utils'

type Point = {x: number, z: number}
export type PointInteraction = {range: number, onArrival: () => void}
type Step = Point & {cost: number, score: number, parent?: Step}

// Keep searches local even when a target is on the other side of a sealed wall.
const MAX_EXPANSIONS = 192
const PROBE_DISTANCE = 0.16

export class MovementPath {
    private readonly from = new Vector3()
    private readonly to = new Vector3()
    private readonly turns: Point[] = []
    private plannedX = 0
    private plannedZ = 0
    private blocked?: Point

    constructor(private readonly goal: Attackable | Point, readonly stopDistance: number, private readonly size: number,
        private readonly worldSize: number, private readonly positions?: Point[], readonly interaction?: PointInteraction) {}

    get target() { return 'pos' in this.goal ? this.goal : null }
    get destination() { return 'pos' in this.goal ? this.goal.pos : this.goal }
    get waypoint() { return this.turns[this.turns.length - 1] }

    advance() {
        if (!this.waypoint) return false
        this.turns.pop()
        // Only a pursuit continues towards a moving target after its last turn.
        return this.turns.length > 0 || (this.target !== null && !this.positions)
    }

    inRange(pos: Point) {
        return !this.positions && Math.hypot(this.destination.x - pos.x, this.destination.z - pos.z) <= this.stopDistance
    }

    update(pos: Point) {
        if (!this.waypoint || !this.target || Math.hypot(this.target.pos.x - this.plannedX, this.target.pos.z - this.plannedZ) < 1) return true
        // Firing positions belong to the simulation's previous target location.
        return !this.positions && this.plan(pos)
    }

    // Probe the same collision rules as walking, without triggering shrub effects.
    private clear(a: Point, x: number, z: number) {
        if (x < 1 || z < 1 || x > this.worldSize - 2 || z > this.worldSize - 2) return false
        const dx = x - a.x, dz = z - a.z
        const count = Math.ceil(Math.hypot(dx, dz) / PROBE_DISTANCE)
        // A real frame can hit a corner between two path probes. Don't pick
        // the same line again, but allow a step away from the contact.
        if (this.blocked && count) {
            const bx = this.blocked.x - a.x, bz = this.blocked.z - a.z
            const t = Math.min(1, (bx * dx + bz * dz) / (dx * dx + dz * dz))
            if (t > 0 && Math.hypot(bx - t * dx, bz - t * dz) < PROBE_DISTANCE / 2) return false
        }
        this.from.set(a.x, 0, a.z)
        for (let i = 1; i <= count; i++) {
            this.to.set(a.x + dx * i / count, 0, a.z + dz * i / count)
            if (Utils.isMovementCollision(this.size, this.from, this.to)) return false
            this.from.copyFrom(this.to)
        }
        return true
    }

    private clearToRange(pos: Point) {
        const dx = this.plannedX - pos.x, dz = this.plannedZ - pos.z
        const distance = Math.hypot(dx, dz)
        return distance <= this.stopDistance || this.clear(pos,
            this.plannedX - dx * this.stopDistance / distance, this.plannedZ - dz * this.stopDistance / distance)
    }

    private remaining(x: number, z: number) {
        if (!this.positions) return Math.max(0, Math.hypot(x - this.plannedX, z - this.plannedZ) - this.stopDistance)
        let nearest = Infinity
        for (const p of this.positions) nearest = Math.min(nearest, (x - p.x) ** 2 + (z - p.z) ** 2)
        return Math.sqrt(nearest)
    }

    plan(pos: Point, blocked?: Point) {
        this.turns.length = 0
        this.blocked = blocked
        this.plannedX = this.destination.x
        this.plannedZ = this.destination.z
        if (!this.positions && this.clearToRange(pos)) return true

        const start: Step = {x: pos.x, z: pos.z, cost: 0, score: 0}
        let route = this.search(start, 1, MAX_EXPANSIONS)
        if (this.target) {
            if (!route.reached) return false
        } else {
            // A tile center can be blocked even when a narrow strip beside a cliff is walkable.
            // Refine from the closest reachable step, keeping its route back to the player.
            if (!route.reached) route = this.search(route.end, 0.25, 64)
            if (!route.reached) route = this.search(route.end, 1 / 16, 24)
            if (!route.reached) route = this.search(route.end, 1 / 128, 24)
            if (route.end === start) return false
            if (route.reached && !this.inRange(route.end)) {
                // The last leg was checked only up to the edge of interaction range.
                const dx = route.end.x - this.plannedX, dz = route.end.z - this.plannedZ
                const fraction = this.stopDistance / Math.hypot(dx, dz)
                this.turns.push(this.stopDistance === 0 ? this.destination : {
                    x: this.plannedX + dx * fraction, z: this.plannedZ + dz * fraction,
                })
            }
        }

        // Skip redundant tile centers, but never cut across a blocked corner.
        let turn = route.end
        while (turn.parent) {
            this.turns.push(turn)
            let previous = turn.parent
            while (previous.parent && this.clear(previous.parent, turn.x, turn.z)) previous = previous.parent
            turn = previous
        }
        return true
    }

    private search(start: Step, stride: number, limit: number) {
        let nearest = start
        let nearestDistance = this.remaining(start.x, start.z)
        const open = [start]
        const best = new Map<number, Step>()
        const rowSize = this.worldSize / stride
        for (let i = 0; i < limit && open.length; i++) {
            let index = 0
            for (let j = 1; j < open.length; j++) if (open[j].score < open[index].score) index = j
            const current = open.splice(index, 1)[0]
            if (current !== start && best.get(current.x * rowSize + current.z) !== current) continue
            const remaining = current.score - current.cost
            if (current !== start && (this.positions ? remaining === 0 : remaining <= 1.5 && this.clearToRange(current))) {
                return {end: current, reached: true}
            }
            const cx = Math.round(current.x / stride) * stride, cz = Math.round(current.z / stride) * stride
            for (let x = cx - stride; x <= cx + stride; x += stride) {
                for (let z = cz - stride; z <= cz + stride; z += stride) {
                    if (x === current.x && z === current.z || x === start.x && z === start.z) continue
                    const key = x * rowSize + z
                    const cost = current.cost + Math.hypot(x - current.x, z - current.z)
                    if (cost >= (best.get(key)?.cost ?? Infinity) || !this.clear(current, x, z)) continue
                    const distance = this.remaining(x, z)
                    const step = {x, z, cost, score: cost + distance, parent: current}
                    if (distance < nearestDistance || (distance === nearestDistance && cost < nearest.cost)) {
                        nearest = step
                        nearestDistance = distance
                    }
                    open.push(step)
                    best.set(key, step)
                }
            }
        }
        return {end: nearest, reached: false}
    }
}
