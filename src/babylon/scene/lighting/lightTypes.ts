import type { AbstractMesh, Color3, Matrix, ShadowGenerator, SpotLight, Vector3 } from '@babylonjs/core'

export interface StaticLightProfile {
    color: Color3
    height: number
    intensity: number
    range: number
    flicker?: boolean
    flickerPosition?: boolean
    pulse?: boolean | Readonly<{speed: number, phase: number, amplitude: number}>
    castsShadows?: boolean
    castsActorShadows?: boolean
    direction?: Vector3
    angle?: number
    priority?: number
    outdoorRangeFactor?: number
    shadowMapSize?: number
    // Requires an actor in range. Throttle motion updates while one is present.
    shadowMotionInterval?: number
}

export interface StaticLightSource {
    id: string
    position: Vector3
    profile: StaticLightProfile
    registeredPosition: Vector3
    registeredProfile: StaticLightProfile
    visible: boolean
    flickerPhase: number
    shaderWanted: boolean
    shaderWeight: number
    shaderIntensity: number
    shaderRange: number
    shaderDirection: Vector3
    shaderCutoff: number
}

export interface StaticLightSlot {
    light: SpotLight
    shadow: ShadowGenerator | null
    standardShadow: ShadowGenerator | null
    largeCampfireShadow: ShadowGenerator | null
    source: StaticLightSource | null
    active: boolean
    shadowActive: boolean
    weight: number
    flickerOffset: Vector3
    actorShadowCasters: Set<AbstractMesh>
    shadowMotion?: {poses: WeakMap<AbstractMesh, Matrix>, nextFrame: number, interval: number}
    staticShadowCasters: Set<AbstractMesh>
}
