import {MaterialPluginBase, PBRBaseMaterial, type AbstractMesh, type Material, type MaterialDefines, type Scene} from '@babylonjs/core'
import {terrainNoiseShader} from './terrainNoiseShader'
import {decorationFrostFinish, decorationFrostShader} from './cavernFrost'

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
            CUSTOM_VERTEX_DEFINITIONS: guard(`attribute vec2 ${this.attribute}; ${varying}`),
            CUSTOM_VERTEX_UPDATE_WORLDPOS: guard(`
                vFrostContact = vec2(${this.attribute}.x, worldPos.y - finalWorld[3].y + ${this.attribute}.y);
            `),
        }
        return {
            CUSTOM_FRAGMENT_DEFINITIONS: guard(varying + terrainNoiseShader + decorationFrostShader),
            CUSTOM_FRAGMENT_BEFORE_LIGHTS: guard(`
                frostFinish = vec2(0.);
                if (vFrostContact.x > 0.) {
                    freezeDecoration(surfaceAlbedo, vPositionW, normalW, vFrostContact.y, vFrostContact.x, ${this.bones ? '1.' : '0.'});
                }
            `),
            CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: guard(decorationFrostFinish),
            // The embedded remains use glTF light attenuation. Lift only the
            // frozen patches under direct light, preserving unlit cavities.
            CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: this.bones ? guard(`
                #ifndef UNLIT
                    finalDiffuse *= 1. + 4.4 * frostFinish.x;
                #endif
            `) : '',
        }
    }
}
