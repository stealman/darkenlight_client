import type { AnimationGroup, Skeleton } from '@babylonjs/core'

export const HUMAN_MODEL_FILE = 'human_male.glb'
export const HUMAN_MODEL_SCALE = [0.3, 0.28, -0.3] as const
export const HUMAN_ANIMATION_SPEED = { idle: 1, walk: 3, run: 3.2, combatIdle: 1 } as const
export const WAND_RELEASE_FRAME = 2220 // Blender frame 888

export function bowAimDuration(hitTimeMs: number, distance: number) {
    return hitTimeMs - 100 * distance / 5
}

export function bowAimSpeed(durationMs: number) {
    return 1150 / durationMs
}

// Blender 24 FPS -> imported glTF 60 FPS. All unauthored actions temporarily use JAB.
const authoredRanges: Record<string, { startFrame: number, endFrame: number }> = {
    Idle: { startFrame: 0, endFrame: 75 },
    Walk: { startFrame: 100, endFrame: 250 },
    Run: { startFrame: 275, endFrame: 425 },
    CombatIdle: { startFrame: 450, endFrame: 525 },
    Slash: { startFrame: 550, endFrame: 625 },
    Jab: { startFrame: 650, endFrame: 725 },
    LeftSlash: { startFrame: 750, endFrame: 825 },
    RightSlash: { startFrame: 850, endFrame: 925 },
    HighJab: { startFrame: 950, endFrame: 1025 },
    Slash2: { startFrame: 1050, endFrame: 1125 },
    BowAim: { startFrame: 1150, endFrame: 1225 },
    CombatIdleTwoHanded: { startFrame: 1250, endFrame: 1325 },
    GreatAxeAttack: { startFrame: 1350, endFrame: 1425 },
    OreMining: { startFrame: 1450, endFrame: 1525 },
    TwoHandedSwordAttack: { startFrame: 1550, endFrame: 1625 },
    TwoHandedSwordAttack2: { startFrame: 1650, endFrame: 1725 },
    Death: { startFrame: 1850, endFrame: 1925 },
    Pickup: { startFrame: 1950, endFrame: 1975 },
    SittingIdle: { startFrame: 2000, endFrame: 2075 },
    SPELL_CASTING_WAND_1: { startFrame: 2100, endFrame: 2175 },
    SPELL_RELEASE_WAND_1: { startFrame: 2200, endFrame: 2237.5 },
    GetUp: { startFrame: 2250, endFrame: 2462.5 }, // Blender frames 900–985
    GroundSitDown: { startFrame: 2500, endFrame: 2675 },
    GroundStandUp: { startFrame: 2700, endFrame: 2875 },
}

export function getHumanAnimationRange(name: string) {
    return authoredRanges[name] ?? authoredRanges.Jab
}

export function createGatheringLoop(source: AnimationGroup) {
    // Only Blender frames 593–600 keep both hands on the handle. The full clip opens and closes in idle.
    const peak = 593 * 2.5
    const impact = 600 * 2.5
    const loop = source.clone('GatheringLoop', undefined, true)
    loop.from = 0
    loop.to = 30
    for (const {animation} of loop.targetedAnimations) {
        const keys = []
        for (let frame = 0; frame <= loop.to; frame++) {
            // Ease the lift out of contact, then accelerate into the next impact.
            const lifting = frame <= 18
            const t = lifting ? frame / 18 : (frame - 18) / 12
            const height = lifting ? t * t * (3 - 2 * t) : 1 - t * t * (2 - t)
            keys.push({frame, value: animation.evaluate(impact + (peak - impact) * height)})
        }
        animation.setKeys(keys)
    }
    return loop
}

export function prepareHumanSkeleton(skeleton: Skeleton) {
    const ids: Record<string, string> = {
        Body: 'Bone.001', Head: 'Bone.002',
        'Arm.L': 'Bone.010', 'Arml.L': 'Bone.011', 'Hand.L': 'Bone.012',
        'Arm.R': 'Bone.003', 'Arml.R': 'Bone.004', 'Hand.R': 'Bone.009',
        'UpperLeg.L': 'Bone.008', 'UpperLeg.R': 'Bone.006',
    }
    skeleton.bones.forEach(bone => {
        if (ids[bone.name]) bone.id = ids[bone.name]
    })
}
