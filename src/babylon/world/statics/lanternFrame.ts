import { ArcRotateCamera, Color3, Matrix, Vector3, Vector4, type Mesh, type Scene } from '@babylonjs/core'
import type { PBRCustomMaterial } from '@babylonjs/materials'
import { MyPlayer } from '@/data/myPlayer'
import { Lights } from '@/babylon/scene/lights'
import { Settings } from '@/settings/settings'
import { updateTreeWind, WIND_FULL_RADIUS_SQUARED, WIND_RADIUS_SQUARED } from '../foliageMotion'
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

export const lanternFrameParts: Matrix[] = []
visitLanternFrame((w, h, d, x, y, z) => lanternFrameParts.push(Matrix.Scaling(w, h, d).setTranslationFromFloats(x, y, z)))

// Only the colour material swings. All shadow passes read the resting instance
// matrices, including when a moving actor forces a fresh shadow map.
export class LanternSwing {
    readonly frames = new Map<number, number>()
    private pivots = new Float32Array(0)

    constructor(material: PBRCustomMaterial) {
        const scene = material.getScene()
        const wind = Vector4.Zero()
        const observer = scene.onBeforeCameraRenderObservable.add(camera => {
            const center = MyPlayer.myChar?.pos ?? (camera instanceof ArcRotateCamera ? camera.target : null)
            updateTreeWind(wind, this.frames.size && Settings.isDetalLevelHigh() && !Lights.indoor ? center : null)
        })
        material.onDisposeObservable.addOnce(() => scene.onBeforeCameraRenderObservable.remove(observer))
        material.AddAttribute('lanternPivot')
        material.AddUniform('lanternWind', 'vec4', wind)
        const parts = material.CustomParts
        material.Vertex_Definitions(`${parts.Vertex_Definitions ?? ''}
            attribute vec4 lanternPivot;
        `)
        material.Vertex_After_WorldPosComputed(`${parts.Vertex_After_WorldPosComputed ?? ''}
            #ifdef THIN_INSTANCES
            if (lanternWind.w > 0.0 && lanternPivot.w > 0.0) {
                vec3 anchor = finalWorld[3].xyz - lanternPivot.xyz;
                vec2 delta = anchor.xz - lanternWind.xy;
                float strength = lanternWind.w * (1.0 - smoothstep(${WIND_FULL_RADIUS_SQUARED.toFixed(2)},
                    ${WIND_RADIUS_SQUARED.toFixed(2)}, dot(delta, delta)));
                if (strength > 0.0) {
                    float phase = lanternWind.z * 1.34 - dot(anchor.xz, vec2(.76, -.36));
                    float angle = .08 * strength * (.65 * sin(phase - .45)
                        + .35 * sin(lanternWind.z * 4.65 + lanternPivot.w - 1.0));
                    vec3 axis = normalize(vec3(.35, 0.0, .68));
                    float s = sin(angle), c = 1.0 - cos(angle);
                    vec3 swing = cross(axis, worldPos.xyz - anchor);
                    worldPos.xyz += s * swing + c * cross(axis, swing);
                    vPositionW = worldPos.xyz;
                    #ifdef NORMAL
                    vec3 tilt = cross(axis, vNormalW);
                    vNormalW += s * tilt + c * cross(axis, tilt);
                    #endif
                }
            }
            #endif
        `)
    }

    upload(mesh: Mesh, count: number) {
        if (!count) return
        const grow = this.pivots.length < count * 4
        if (grow) this.pivots = new Float32Array(Math.max(count * 4, this.pivots.length * 2))
        else this.pivots.fill(0, 0, count * 4)
        for (const [first, phase] of this.frames) {
            for (let i = 0; i < lanternFrameParts.length; i++) {
                const offset = (first + i) * 4
                const m = lanternFrameParts[i].m
                this.pivots[offset] = m[12]
                this.pivots[offset + 1] = m[13]
                this.pivots[offset + 2] = m[14]
                this.pivots[offset + 3] = 1 + phase
            }
        }
        if (grow) mesh.thinInstanceSetBuffer('lanternPivot', this.pivots, 4, false)
        else mesh.thinInstanceBufferUpdated('lanternPivot')
    }
}

export function registerLanternFlame(scene: Scene, id: string, anchor: Vector3, scale = 1) {
    StaticFireParticleManager.register(scene, id, {
        profile: 'lantern', x: anchor.x, y: anchor.y - LANTERN_FIRE_DROP * scale, z: anchor.z,
        fireHalfWidth: 0.025 * scale, fireHalfDepth: 0.025 * scale, fireMaxY: 0.015 * scale,
        smokeHalfWidth: 0.04 * scale, smokeHalfDepth: 0.04 * scale, smokeMinY: 0.08 * scale, smokeMaxY: 0.12 * scale,
    })
}
