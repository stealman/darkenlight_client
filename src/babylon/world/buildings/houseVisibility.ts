import { Vector2, Vector4 } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import type { PBRCustomMaterial } from '@babylonjs/materials'

const visibilityByScene = new WeakMap<Scene, HouseVisibility>()

export function houseWallMask(x: number, z: number, halfWidth: number, halfDepth: number) {
    return (x <= -halfWidth ? 1 : x >= halfWidth ? 2 : 0)
        | (z <= -halfDepth ? 4 : z >= halfDepth ? 8 : 0)
}

export function packHousePlacement(slot: number, walls: number) {
    return (slot + 1) * 16 + walls
}

class HouseVisibility {
    readonly player = Vector4.Zero()
    readonly target = Vector4.Zero()
    readonly interior = new Vector2(-2, -2)
    readonly nearWalls = Vector2.Zero()
    readonly view = new Vector2(0, 0.58)

    reset() {
        this.player.z = this.target.z = 0
        this.interior.set(-2, -2)
        this.nearWalls.set(0, 0)
        this.view.set(0, 0.58)
    }
}

export function getHouseVisibility(scene: Scene) {
    let visibility = visibilityByScene.get(scene)
    if (!visibility) {
        visibility = new HouseVisibility()
        visibilityByScene.set(scene, visibility)
    }
    return visibility
}

export function configureHouseReveal(material: PBRCustomMaterial, placement: string, roof?: string) {
    const visibility = getHouseVisibility(material.getScene())
    material.AddUniform('houseReveal', 'vec4', visibility.player)
    material.AddUniform('houseTargetReveal', 'vec4', visibility.target)
    material.AddUniform('houseInteriors', 'vec2', visibility.interior)
    material.AddUniform('houseNearWalls', 'vec2', visibility.nearWalls)
    material.AddUniform('houseView', 'vec2', visibility.view)
    const parts = material.CustomParts
    if (roof) material.Vertex_MainEnd(`
        ${parts.Vertex_MainEnd ?? ''}
        #ifndef SM_NORMALBIAS
            float roofSlot = floor((${placement}) / 16.0) - 1.0;
            if ((${roof}) && (houseView.x > 0.5 || any(lessThan(abs(vec2(roofSlot) - houseInteriors), vec2(0.5))))) {
                gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            }
        #endif
    `)
    material.Fragment_Definitions(`
        ${parts.Fragment_Definitions ?? ''}
        vec4 houseWallBits(float walls) {
            return mod(floor(walls * vec4(1.0, 0.5, 0.25, 0.125)), 2.0);
        }
        float houseCoverage(vec4 reveal) {
            if (reveal.z > 0.0 && gl_FragCoord.z * sign(reveal.w) < reveal.w) {
                vec2 offset = gl_FragCoord.xy - reveal.xy;
                float distanceSquared = dot(offset, offset) * reveal.z;
                return smoothstep(houseView.y, 1.0, distanceSquared);
            }
            return 1.0;
        }
    `)
    material.Fragment_MainBegin(`
        ${parts.Fragment_MainBegin ?? ''}
        #ifndef SM_NORMALBIAS
            float revealPlacement = floor((${placement}) + 0.5);
            if (revealPlacement >= 16.0 && (houseReveal.z > 0.0 || houseTargetReveal.z > 0.0)) {
                float coverage = min(houseCoverage(houseReveal), houseCoverage(houseTargetReveal));
                if (coverage < 1.0) {
                    float room = floor(revealPlacement / 16.0) - 1.0;
                    if (room == houseInteriors.x || room == houseInteriors.y) {
                        float nearWalls = room == houseInteriors.x ? houseNearWalls.x : houseNearWalls.y;
                        float walls = mod(revealPlacement, 16.0);
                        vec4 partWalls = houseWallBits(walls);
                        // Corners touching a far wall stay intact along with that wall.
                        bool onNearWall = walls > 0.0 && dot(partWalls, 1.0 - houseWallBits(nearWalls)) < 0.5;
                        coverage = onNearWall ? mix(0.35, 1.0, coverage) : 1.0;
                    }
                    if (coverage < 1.0) {
                        float dither = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
                        if (coverage <= dither) discard;
                    }
                }
            }
        #endif
    `)
}
