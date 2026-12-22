import type { PBRCustomMaterial } from '@babylonjs/materials'
import { Settings } from '@/settings/settings'

/** Vary only the emitted light. All panes of one instance share a flame. */
export function configureFirelight(material: PBRCustomMaterial, lit = 'true') {
    material.AddUniform('firelightTime', 'float', null)
    const attach = material.AttachAfterBind.bind(material)
    material.AttachAfterBind = (mesh, effect) => {
        attach(mesh, effect)
        effect.setFloat('firelightTime', Settings.isDetalLevelHigh() ? performance.now() * .001 : -1)
    }

    const parts = material.CustomParts
    const varying = 'varying vec3 vFirelightTint;'
    material.Vertex_Definitions(`${parts.Vertex_Definitions ?? ''}
        ${varying}`)
    material.Fragment_Definitions(`${parts.Fragment_Definitions ?? ''}
        ${varying}`)
    material.Vertex_After_WorldPosComputed(`${parts.Vertex_After_WorldPosComputed ?? ''}
        vFirelightTint = vec3(1.0);
        if (firelightTime >= 0.0 && (${lit})) {
            // Use the resting origin so camera motion and lantern sway cannot change the phase.
            float phase = dot(finalWorld[3].xz, vec2(2.37, 4.13));
            float flame = .52 * sin(firelightTime * 5.3 + phase)
                        + .31 * sin(firelightTime * 9.1 + phase * 1.7)
                        + .17 * sin(firelightTime * 17.6 - phase * .73);
            // A dim flame is more amber, the brighter peaks turn pale gold.
            vFirelightTint += flame * vec3(.085, .16, .24);
        }
    `)
}
