import { Vector3 } from '@babylonjs/core'
import { lightningNoise as noise, type LightningRibbons } from './lightningRibbons'

export type GroundHeight = (x: number, z: number) => number | undefined
export const LIGHTNING_GROUND_SPARK_COUNT = 8

type GroundSpark = {
    origin: Vector3
    x: number
    y: number
    z: number
    lift: number
    flight: number
    hold: number
    fade: number
    width: number
}

const warm = {warm: true}
const clamp = (value: number) => Math.min(1, Math.max(0, value))

export class LightningGroundSparks {
    private readonly sparks: GroundSpark[] = []
    private readonly start = Vector3.Zero()
    private readonly end = Vector3.Zero()
    readonly durationMs: number

    constructor(impact: Vector3, seed: number, groundHeight: GroundHeight, private readonly strength: number, center: Vector3) {
        const radius = Math.hypot(impact.x - center.x, impact.z - center.z)
        const rotation = noise(seed + 27) * Math.PI * 2
        let duration = 0
        for (let i = 0; i < LIGHTNING_GROUND_SPARK_COUNT; i++) {
            const sparkSeed = seed + 53 * i
            const angle = rotation + i * Math.PI * 2 / LIGHTNING_GROUND_SPARK_COUNT + (noise(sparkSeed + 9) - 0.5) * 0.72
            const reach = radius + 0.24 + noise(sparkSeed + 10) * 0.54
            const x = center.x + Math.cos(angle) * reach
            const z = center.z + Math.sin(angle) * reach
            const originY = center.y + (impact.y - center.y) * (0.72 + noise(sparkSeed + 16) * 0.45)
            const floor = groundHeight(x, z)
            if (floor === undefined || floor > originY + 0.12) continue
            const origin = new Vector3(center.x + Math.cos(angle) * radius, originY, center.z + Math.sin(angle) * radius)
            const drop = Math.max(0, originY - floor)
            const flight = Math.min(0.72, 0.24 + Math.sqrt(drop) * 0.2 + noise(sparkSeed + 12) * 0.19)
            const hold = 0.10 + noise(sparkSeed + 13) * 0.08
            const fade = 0.20 + noise(sparkSeed + 14) * 0.13
            this.sparks.push({
                origin, x, y: floor + 0.035, z, flight, hold, fade,
                lift: 0.55 + noise(sparkSeed + 11) * 0.85,
                width: 0.045 + noise(sparkSeed + 15) * 0.031,
            })
            duration = Math.max(duration, flight + hold + fade)
        }
        this.durationMs = duration * 1000
    }

    render(ribbons: LightningRibbons, elapsedMs: number) {
        if (elapsedMs >= this.durationMs) return
        const age = Math.max(0, elapsedMs) / 1000
        for (const spark of this.sparks) {
            const rest = age - spark.flight
            const fade = 1 - clamp((rest - spark.hold) / spark.fade)
            if (fade <= 0) continue

            const front = clamp(age / spark.flight)
            this.position(spark, front, this.end)
            this.position(spark, Math.max(0, front - 0.16), this.start)
            if (rest >= 0) {
                const settle = clamp(rest / 0.07)
                this.start.x += (spark.x - this.start.x) * settle
                this.start.y += (spark.y + 0.09 - this.start.y) * settle
                this.start.z += (spark.z - this.start.z) * settle
            }
            const brightness = 0.8 * this.strength * fade * clamp(age / 0.025) * (1 - 0.25 * front)
            ribbons.segment(this.start, this.end, spark.width * (0.65 + 0.35 * fade), brightness, warm)
        }
    }

    private position(spark: GroundSpark, t: number, position: Vector3) {
        position.set(
            spark.origin.x + (spark.x - spark.origin.x) * t,
            spark.origin.y + (spark.y - spark.origin.y) * t + spark.lift * t * (1 - t),
            spark.origin.z + (spark.z - spark.origin.z) * t,
        )
    }
}
