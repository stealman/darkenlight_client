import {MaterialPluginBase, PBRBaseMaterial, type AbstractMesh, type Material, type MaterialDefines, type Scene} from '@babylonjs/core'
import {terrainNoiseShader} from './terrainNoiseShader'
import {boneWeatherShader, decorationSurfaceFinish, decorationFrostShader} from './cavernFrost'
import {boneGroundShader} from './statics/primitiveCampGround'

// Equipment shares materials with held weapons, loot and previews. Only compile
// the frost variant on meshes with a contact buffer, and skip clean instances.
export function addDecorationFrost(material: Material | null, bones = false) {
    if (material instanceof PBRBaseMaterial && !material.pluginManager?.getPlugin('DecorationFrost')) {
        new DecorationFrost(material, bones)
    }
}

class DecorationFrost extends MaterialPluginBase {
    constructor(material: Material, private readonly bones: boolean) {
        super(material, 'DecorationFrost', 310, {DECORATION_FROST: false})
        this._enable(true)
    }

    private get attribute() {
        // Remains have embedded textures and can use the spare prefab UV pair.
        return this.bones ? 'uvc' : 'frostContact'
    }

    prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh) {
        defines['DECORATION_FROST'] = mesh.isVerticesDataPresent(this.attribute)
    }

    getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh) {
        if (mesh.isVerticesDataPresent(this.attribute)) attributes.push(this.attribute)
    }

    getCustomCode(shaderType: string): Record<string, string> {
        const guard = (code: string) => `#if defined(DECORATION_FROST) && defined(THIN_INSTANCES)\n${code}\n#endif\n`
        const varying = 'varying vec2 vFrostContact;'
        if (shaderType === 'vertex') return {
            CUSTOM_VERTEX_DEFINITIONS: guard(`attribute vec2 ${this.attribute}; ${varying}${this.bones ? boneGroundShader : ''}`),
            CUSTOM_VERTEX_UPDATE_WORLDPOS: guard(`
                vFrostContact = vec2(${this.attribute}.x, worldPos.y - finalWorld[3].y + ${this.attribute}.y);
                ${this.bones ? `
                if (uvc.y < 0.) {
                    // Interpolate outdoor coverage in [2,3], apart from cave frost in [0,1].
                    vec2 localXZ = worldPos.xz - floor(finalWorld[3].xz);
                    vFrostContact.x = 2. + campBoneGround(localXZ, vec2(uvc.x, 0.)).x;
                }` : ''}
            `),
        }
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: guard(varying + terrainNoiseShader + decorationFrostShader + (this.bones ? boneWeatherShader : '')),
            CUSTOM_FRAGMENT_BEFORE_LIGHTS: guard(`
                decorationFinish = vec2(0.);
                if (vFrostContact.x != 0.) {
                    ${this.bones ? `if (vFrostContact.x > 1.5) snowOnBone(surfaceAlbedo, vPositionW, normalW, vFrostContact.y, vFrostContact.x - 2.);
                        else weatherBone(surfaceAlbedo, vPositionW, normalW, vFrostContact.y, vFrostContact.x);`
                        : 'freezeDecoration(surfaceAlbedo, vPositionW, normalW, vFrostContact.y, vFrostContact.x, 0.);'}
                }
            `),
            CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: guard(decorationSurfaceFinish),
            // Compensate for glTF light attenuation relative to the camp bones.
            // Only affect diffuse light so unlit cavities stay dark.
            CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: this.bones ? guard(`
                #ifndef UNLIT
                    if (vFrostContact.x > 0. && vFrostContact.x < 1.5) finalDiffuse *= 1. + 4.4 * decorationFinish.x;
                    else if (vFrostContact.x < 0.) finalDiffuse *= 4.2;
                #endif
            `) : '',
        }
    }
}
