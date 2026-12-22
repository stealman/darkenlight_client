import { Material, PBRMaterialDefines, Vector2, Vector4 } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import type { PBRCustomMaterial } from '@babylonjs/materials'
import { configureMobReveals, forEachMobReveal, MobReveals } from '../screenReveal'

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
    readonly mobs = new MobReveals()
    readonly mobRooms: number[] = []
    readonly mobWalls: number[] = []
    readonly mobScreen = Vector4.Zero()
    readonly interior = new Vector2(-2, -2)
    readonly nearWalls = Vector2.Zero()
    readonly view = new Vector2(0, 0.58)

    wallsFor(slot: number) {
        if (slot === this.interior.x) return this.nearWalls.x
        if (slot === this.interior.y) return this.nearWalls.y
        for (let i = 0; i < this.mobs.count; i++) {
            if (slot === this.mobRooms[i]) return this.mobWalls[i]
        }
    }

    reset() {
        this.mobs.setCount(0)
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

export function configureHouseReveal(material: PBRCustomMaterial, placement: string, roof: string, blended = false) {
    const visibility = getHouseVisibility(material.getScene())
    material.AddUniform('houseInteriors', 'vec2', visibility.interior)
    material.AddUniform('houseView', 'vec2', visibility.view)
    configureMobReveals(material, visibility.mobs)
    const parts = material.CustomParts
    material.Vertex_MainEnd(`
        ${parts.Vertex_MainEnd ?? ''}
        float roofSlot = floor((${placement}) / 16.0) - 1.0;
        if (${roof}) {
            bool hiddenRoof = houseView.x > 0.5 || any(lessThan(abs(vec2(roofSlot) - houseInteriors), vec2(0.5)));
            ${forEachMobReveal('hiddenRoof = hiddenRoof || abs(roofSlot - mobInfo.x) < 0.5;')}
            if (hiddenRoof) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }
    `)
    if (!blended) return

    // As in the tree cutout, keep the PBR lighting of the opaque surface and set the final alpha after lighting.
    material.customShaderNameResolve = (...args) => {
        const defines = args[4]
        if (defines instanceof PBRMaterialDefines) defines.ALPHABLEND = false
        return material.Builder(...args)
    }
    material.useSpecularOverAlpha = false
    material.useRadianceOverAlpha = false
    material.transparencyMode = Material.MATERIAL_ALPHABLEND
    material.alpha = 0.999
    material.forceDepthWrite = true
    material.AddUniform('houseReveal', 'vec4', visibility.player)
    material.AddUniform('houseTargetReveal', 'vec4', visibility.target)
    material.AddUniform('houseNearWalls', 'vec2', visibility.nearWalls)
    material.Fragment_Definitions(`
        ${parts.Fragment_Definitions ?? ''}
        vec4 houseWallBits(float walls) {
            return mod(floor(walls * vec4(1.0, 0.5, 0.25, 0.125)), 2.0);
        }
        float houseCutoutAlpha(vec4 reveal) {
            if (reveal.z <= 0.0 || gl_FragCoord.z * sign(reveal.w) >= reveal.w) return 1.0;
            vec2 offset = gl_FragCoord.xy - reveal.xy;
            return smoothstep(houseView.y, 1.0, dot(offset, offset) * reveal.z);
        }
    `)
    material.Fragment_Before_FragColor(`
        ${parts.Fragment_Before_FragColor ?? ''}
        float housePlacement = floor((${placement}) + 0.5);
        float room = floor(housePlacement / 16.0) - 1.0;
        float walls = mod(housePlacement, 16.0);
        bool playerInside = abs(room - houseInteriors.x) < 0.5;
        bool inside = playerInside || abs(room - houseInteriors.y) < 0.5;
        float nearWallMask = playerInside ? houseNearWalls.x : houseNearWalls.y;
        float edge = min(houseCutoutAlpha(houseReveal), houseCutoutAlpha(houseTargetReveal));
        ${forEachMobReveal(`
            if (abs(room - mobInfo.x) < 0.5) {
                inside = true;
                nearWallMask = mobInfo.y;
            }
            edge = min(edge, houseCutoutAlpha(mobCircle));
        `)}
        if (!inside || (walls > 0.0 && dot(houseWallBits(walls), 1.0 - houseWallBits(nearWallMask)) < 0.5)) {
            float opacity = inside ? 0.25 : 0.30;
            finalColor.a *= mix(opacity, 1.0, edge);
        }
    `)
}
