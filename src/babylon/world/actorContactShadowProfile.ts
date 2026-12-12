export const ACTOR_CONTACT_SHADOW_OPACITY = 0.34

export function actorContactShadowRadius(boxSize: number): number {
    return Math.max(0.36, boxSize * 0.65)
}

export const actorContactShadowFalloffShader = `
    float actorContactShadowFalloff(float radiusSquared) {
        return 1.0 - smoothstep(0.15, 1.0, radiusSquared);
    }
`
