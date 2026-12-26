import {RawTexture, Scene, Texture, Vector2, VertexData} from '@babylonjs/core'
import {PBRCustomMaterial} from '@babylonjs/materials'
import {EquipBatchMesh} from '@/babylon/item/equipManager'
import {gemstones, gemKinds, jewelMetals} from '@game/character/items/codebook/jewelsCodebook'

const metals = [0xaba7a6, 0xede4fa, 0xffc248, 0x63bd4c, 0xee8649, 0xbeb555,
    0x58caff, 0xbd5354, 0x625e68, 0x4267ff, 0xeeeef1, 0xde58e5]
const gems = [0x241d24, 0xff1736, 0x1862ff, 0x16e75a]

export function jewelOffset(oreId: number, attributes: Map<string, number | string> | Record<string, number | string>) {
    const stones = String((attributes instanceof Map ? attributes.get('stones') : attributes.stones) ?? '')
    const [first = 0, second = 0] = stones.split(',').map(id => {
        const gem = gemstones.get(Number(id))
        return gem ? gemKinds.indexOf(gem.kind) + 1 : 0
    })
    return new Vector2(Math.max(0, jewelMetals.findIndex(m => m[0] === oreId)), first + 4 * second)
}

// Each texel triplet holds metal and two independently replaceable settings.
// All dropped rings and necklaces share this material, including empty sockets.
function jewelMaterial(scene: Scene) {
    const pixels: number[] = []
    for (const lower of gems) for (const upper of gems) for (const metal of metals) {
        for (const color of [metal, upper, lower]) pixels.push(color >> 16, (color >> 8) & 255, color & 255, 255)
    }
    const texture = RawTexture.CreateRGBATexture(new Uint8Array(pixels), metals.length * 3, 16, scene,
        false, false, Texture.NEAREST_SAMPLINGMODE)
    texture.gammaSpace = true
    const mat = new PBRCustomMaterial('ground-jewelry', scene)
    mat.albedoTexture = texture
    mat.metallic = .46
    mat.roughness = .27
    mat.usePhysicalLightFalloff = false
    mat.directIntensity = .65
    mat.environmentIntensity = .6
    mat.AddAttribute('uvc')
    mat.Vertex_Definitions('attribute vec2 uvc;')
    mat.Vertex_Before_PositionUpdated(`uvUpdated += uvc / vec2(${metals.length}.0, 16.0);`)
    mat.Fragment_Before_FinalColorComposition('finalEmissive += surfaceAlbedo * 0.21;')
    return mat
}

export function jewelGeometry(necklace: boolean) {
    const positions: number[] = [], indices: number[] = [], uvs: number[] = []
    // Sweep a closed, bevelled profile around an ellipse on the ground plane.
    function lathe(x: number, z: number, rx: number, rz: number, profile: number[][],
                   steps = 24, part = 0, yaw = 0, tilt = 0) {
        const start = positions.length / 3
        const c = Math.cos(yaw), s = Math.sin(yaw)
        profile.forEach(([radius, height], row) => {
            for (let i = 0; i < steps; i++) {
                const angle = 2 * Math.PI * i / steps
                const dx = Math.cos(angle) * radius * rx, dz = Math.sin(angle) * radius * rz
                positions.push(x + c * dx - s * dz, height + dx * tilt, z + s * dx + c * dz)
                uvs.push((part + .5) / (3 * metals.length), .5 / 16)
                if (!row) continue
                const prev = start + (row - 1) * steps
                const a = prev + i, b = prev + (i + 1) % steps
                if (profile[row - 1][0]) indices.push(a, b, a + steps)
                if (radius) indices.push(b, b + steps, a + steps)
            }
        })
    }

    function setting(z: number, radius: number, y: number, part: number) {
        lathe(0, z, radius, radius, [[0, y], [1.22, y], [1.22, y + .022],
            [1.08, y + .033], [.93, y + .033], [.93, y + .018], [0, y + .018]], 16)
        lathe(0, z, radius, radius, [[0, y + .017], [1, y + .02], [.97, y + .034],
            [.58, y + .062], [0, y + .062]], 8, part)
    }

    if (necklace) {
        const link = [[.57, .018], [.7, .009], [1, .018], [.7, .029], [.57, .018]]
        for (let i = 0; i < 24; i++) {
            const angle = Math.PI * i / 12
            lathe(.175 * Math.cos(angle), .13 + .16 * Math.sin(angle), .024, .038,
                link, 10, 0, angle, i % 2 ? .46 : -.46)
        }
        lathe(0, -.063, .034, .055, link, 14)
        lathe(0, -.197, .108, .165, [[0, 0], [.9, 0], [1, .012], [1, .026],
            [.93, .038], [.86, .038], [.8, .03], [0, .03]])
        setting(-.133, .052, .029, 1)
        setting(-.261, .052, .029, 2)
    } else {
        lathe(0, .02, .168, .168, [[.68, .01], [.75, 0], [.94, 0], [1, .016],
            [1, .065], [.94, .08], [.75, .08], [.68, .069], [.68, .01]])
        lathe(0, -.114, .108, .094, [[0, .015], [.9, .015], [1, .075], [.91, .095], [0, .095]], 12)
        setting(-.114, .072, .094, 1)
    }
    const data = new VertexData()
    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    data.positions = positions
    data.normals = normals
    data.indices = indices
    data.uvs = uvs
    return data
}

export function createJewelMeshes(scene: Scene) {
    const material = jewelMaterial(scene)
    return (['ring', 'necklace'] as const).map(slot => {
        const mesh = new EquipBatchMesh('ground-' + slot, scene)
        jewelGeometry(slot === 'necklace').applyToMesh(mesh)
        mesh.material = material
        mesh.isPickable = false
        mesh.receiveShadows = true
        mesh.setEnabled(false)
        return [slot, mesh] as const
    })
}
