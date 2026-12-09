import { Color3, Vector3, type Scene } from '@babylonjs/core'
import { StaticFireParticleManager } from './staticFireParticleManager'

export const LANTERN_LIGHT_COLOR = new Color3(1, 0.5, 0.18)
const CHAIN_WIDTH = 0.025
const CHAIN_LENGTH = 0.25
const LANTERN_SIZE = 0.2
const LANTERN_HEIGHT = 0.28
const FRAME_WIDTH = 0.022
export const LANTERN_FIRE_DROP = CHAIN_LENGTH + LANTERN_HEIGHT - 0.045

/** Parts relative to the top of the chain. */
export function visitLanternFrame(part: (width: number, height: number, depth: number, x: number, y: number, z: number) => void) {
    part(CHAIN_WIDTH, CHAIN_LENGTH, CHAIN_WIDTH, 0, -CHAIN_LENGTH / 2, 0)
    const center = -CHAIN_LENGTH - LANTERN_HEIGHT / 2
    const halfSize = LANTERN_SIZE / 2
    const halfHeight = LANTERN_HEIGHT / 2
    for (const x of [-halfSize, halfSize]) for (const z of [-halfSize, halfSize]) {
        part(FRAME_WIDTH, LANTERN_HEIGHT, FRAME_WIDTH, x, center, z)
    }
    for (const y of [center - halfHeight, center + halfHeight]) {
        for (const z of [-halfSize, halfSize]) part(LANTERN_SIZE + FRAME_WIDTH, FRAME_WIDTH, FRAME_WIDTH, 0, y, z)
        for (const x of [-halfSize, halfSize]) part(FRAME_WIDTH, FRAME_WIDTH, LANTERN_SIZE + FRAME_WIDTH, x, y, 0)
    }
}

export function registerLanternFlame(scene: Scene, id: string, anchor: Vector3, scale = 1) {
    StaticFireParticleManager.register(scene, id, {
        profile: 'lantern', x: anchor.x, y: anchor.y - LANTERN_FIRE_DROP * scale, z: anchor.z,
        fireHalfWidth: 0.025 * scale, fireHalfDepth: 0.025 * scale, fireMaxY: 0.015 * scale,
        smokeHalfWidth: 0.04 * scale, smokeHalfDepth: 0.04 * scale, smokeMinY: 0.08 * scale, smokeMaxY: 0.12 * scale,
    })
}
