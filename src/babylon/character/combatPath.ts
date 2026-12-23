import { Vector3 } from '@babylonjs/core'
import type { Attackable } from '@/GameManager'
import { Utils } from '@/utils/utils'

type Point = {x: number, z: number}
type Step = Point & {cost: number, score: number, parent?: Step}

// Keep searches local even when a target is on the other side of a sealed wall.
const MAX_EXPANSIONS = 192
const PROBE_DISTANCE = 0.16

export class CombatPath {
    private readonly from = new Vector3()
    private readonly to = new Vector3()
    private readonly turns: Point[] = []
    private plannedX = 0
    private plannedZ = 0
    private blocked?: Point

    constructor(readonly target: Attackable, readonly stopDistance: number, private readonly size: number,
        private readonly worldSize: number, private readonly positions?: Point[]) {}

    get waypoint() { return this.turns[this.turns.length - 1] }

    advance() {
        if (!this.waypoint) return false
        this.turns.pop()
        return !this.positions || this.turns.length > 0
    }

    inRange(pos: Point) {
        return !this.positions && Math.hypot(this.target.pos.x - pos.x, this.target.pos.z - pos.z) <= this.stopDistance
    }

    update(pos: Point) {
        if (!this.waypoint || Math.hypot(this.target.pos.x - this.plannedX, this.target.pos.z - this.plannedZ) < 1) return true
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
        this.plannedX = this.target.pos.x
        this.plannedZ = this.target.pos.z
        if (!this.positions && this.clearToRange(pos)) return true

        // A* from the exact player position to any reachable point in range.
        const start: Step = {x: pos.x, z: pos.z, cost: 0, score: 0}
        const open = [start]
        const best = new Map<number, Step>()
        for (let i = 0; i < MAX_EXPANSIONS && open.length; i++) {
            let index = 0
            for (let j = 1; j < open.length; j++) if (open[j].score < open[index].score) index = j
            const current = open.splice(index, 1)[0]
            if (current !== start && best.get(current.x * this.worldSize + current.z) !== current) continue
            const remaining = current.score - current.cost
            if (current !== start && (this.positions ? remaining === 0 : remaining <= 1.5 && this.clearToRange(current))) {
                // Skip redundant tile centers, but never cut across a blocked corner.
                let turn = current
                while (turn.parent) {
                    this.turns.push(turn)
                    let previous = turn.parent
                    while (previous.parent && this.clear(previous.parent, turn.x, turn.z)) previous = previous.parent
                    turn = previous
                }
                return true
            }
            const cx = Math.round(current.x), cz = Math.round(current.z)
            for (let x = cx - 1; x <= cx + 1; x++) {
                for (let z = cz - 1; z <= cz + 1; z++) {
                    if (x === current.x && z === current.z || x === start.x && z === start.z) continue
                    const key = x * this.worldSize + z
                    const cost = current.cost + Math.hypot(x - current.x, z - current.z)
                    if (cost >= (best.get(key)?.cost ?? Infinity) || !this.clear(current, x, z)) continue
                    const step = {x, z, cost, score: cost + this.remaining(x, z), parent: current}
                    open.push(step)
                    best.set(key, step)
                }
            }
        }
        return false
    }
}
