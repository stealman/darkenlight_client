import type { Vector3 } from '@babylonjs/core'

export const NAME_PROBE_MS = 1000
// Keep the name fully visible until the next probe, then allow its normal fade.
export const NAME_FADE_GRACE_MS = 250

export function inNameRange(player: Vector3, position: Vector3) {
    return (position.x - player.x) ** 2 + (position.z - player.z) ** 2 <= 10 ** 2
}
