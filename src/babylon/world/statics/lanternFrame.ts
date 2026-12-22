import { ArcRotateCamera, Color3, Vector3, Vector4, type Scene } from '@babylonjs/core'
import type { PBRCustomMaterial } from '@babylonjs/materials'
import { MyPlayer } from '@/data/myPlayer'
import { Lights } from '@/babylon/scene/lights'
import { Settings } from '@/settings/settings'
import { updateTreeWind } from '../foliageMotion'
import { configureFirelight } from '../firelight'
import { StaticFireParticleManager } from './staticFireParticleManager'

export const LANTERN_LIGHT_COLOR = new Color3(1, 0.5, 0.18)
const SWING_RADIUS_SQUARED = 15 ** 2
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

export function configureLanternMaterial(material: PBRCustomMaterial) {
    material.metallic = .28
    material.roughness = .58
    material.useGLTFLightFalloff = false
    material.usePhysicalLightFalloff = false
    // Only the opal panes have full red in the baked vertex palette.
    material.Fragment_Before_FinalColorComposition(`
        #ifdef VERTEXCOLOR
        finalEmissive += vColor.rgb * step(.99, vColor.r) * 1.15 * vFirelightTint;
        #endif
    `)

    const scene = material.getScene()
    const wind = Vector4.Zero()
    const observer = scene.onBeforeCameraRenderObservable.add(camera => {
        const center = MyPlayer.myChar?.pos ?? (camera instanceof ArcRotateCamera ? camera.target : null)
        updateTreeWind(wind, Settings.isDetalLevelHigh() && !Lights.indoor ? center : null)
    })
    material.onDisposeObservable.addOnce(() => scene.onBeforeCameraRenderObservable.remove(observer))
    // The GLB pivots at the ring. With no atlas, uvc.x carries phase + 1 on
    // stands and zero on stationary tools. Shadows keep the resting matrices.
    material.AddAttribute('uvc')
    material.AddUniform('lanternWind', 'vec4', wind)
    material.Vertex_Definitions('attribute vec2 uvc;')
    material.Vertex_After_WorldPosComputed(`
        #ifdef THIN_INSTANCES
        if (lanternWind.w > 0.0 && uvc.x > 0.0) {
            vec3 anchor = finalWorld[3].xyz;
            vec2 delta = anchor.xz - lanternWind.xy;
            float strength = lanternWind.w * (1.0 - smoothstep(${(SWING_RADIUS_SQUARED / 4).toFixed(2)},
                ${SWING_RADIUS_SQUARED.toFixed(2)}, dot(delta, delta)));
            if (strength > 0.0) {
                float phase = lanternWind.z * 1.34 - dot(anchor.xz, vec2(.76, -.36));
                float angle = .08 * strength * (.65 * sin(phase - .45)
                    + .35 * sin(lanternWind.z * 4.65 + uvc.x - 1.0));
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
    configureFirelight(material)
}

export function registerLanternFlame(scene: Scene, id: string, anchor: Vector3, scale = 1) {
    StaticFireParticleManager.register(scene, id, {
        profile: 'lantern', x: anchor.x, y: anchor.y - LANTERN_FIRE_DROP * scale, z: anchor.z,
        fireHalfWidth: 0.025 * scale, fireHalfDepth: 0.025 * scale, fireMaxY: 0.015 * scale,
        smokeHalfWidth: 0.04 * scale, smokeHalfDepth: 0.04 * scale, smokeMinY: 0.08 * scale, smokeMaxY: 0.12 * scale,
    })
}
