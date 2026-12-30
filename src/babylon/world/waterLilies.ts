import { Matrix, Mesh, VertexData, type TransformNode } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { Lights } from '@/babylon/scene/lights'
import type { MapBlock } from '@/data/worldDataManager'
import { Settings } from '@/settings/settings'
import { FoliageManager } from './foliageManager'
import type { ContactShadowView } from './terrainContactShadow'
import { isSeaTile, outdoorSurfaceHeight, TERRAIN_CARDINAL_EDGES, WATER_BLOCK_TYPE } from './terrainRoofShape'
import { updateWorldInstanceBuffers } from './worldInstanceBuffers'

type SurfaceSample = (x: number, z: number) => number | undefined

// A cupped, notched pad and loose flecks of duckweed, all in the same opaque pass.
function lilyMesh(parent: TransformNode) {
    const scene = parent.getScene()
    const mesh = new Mesh('waterLilies', scene, parent)
    const positions: number[] = [], colors: number[] = [], indices: number[] = []
    const vertex = (x: number, y: number, z: number, r: number, g: number, b: number) => {
        positions.push(x, y, z)
        colors.push(r, g, b, 1)
        return positions.length / 3 - 1
    }
    vertex(.08, 0, 0, .048, .085, .031)
    for (let i = 0; i <= 14; i++) {
        const a = .24 + i * (2 * Math.PI - .48) / 14
        const x = Math.cos(a), z = Math.sin(a) * .9
        const light = i % 2 ? .82 : 1
        const inner = vertex(.76 * x, .026, .76 * z, .135 * light, .19 * light, .057 * light)
        vertex(.95 * x, .054 + Math.sin(3 * a) * .038, .95 * z, .17, .216, .078)
        vertex(x, -.035, z, .012, .029, .016)
        if (i) {
            indices.push(0, inner - 3, inner)
            for (let j = inner; j <= inner + 1; j++) indices.push(j - 3, j - 2, j, j, j - 2, j + 1)
        }
    }
    for (const [x, z, radius] of [[1.14, -.34, .18], [.96, -.73, .115], [-.72, .91, .21], [-.38, 1.16, .12]]) {
        const start = vertex(x - radius, 0, z, .10, .125, .04)
        vertex(x, .02, z - radius * .7, .23, .22, .066)
        vertex(x + radius, 0, z, .18, .19, .053)
        vertex(x, .03, z + radius * .7, .11, .13, .037)
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    }
    const data = new VertexData()
    data.positions = positions
    data.colors = colors
    data.indices = indices
    data.normals = []
    VertexData.ComputeNormals(positions, indices, data.normals)
    data.applyToMesh(mesh)
    mesh.hasVertexAlpha = false
    mesh.isPickable = false
    mesh.receiveShadows = Settings.isShadowsEnabled()
    const material = new PBRCustomMaterial(mesh.name, scene)
    material.metallic = 0
    material.roughness = .58
    material.specularIntensity = .32
    material.usePhysicalLightFalloff = false
    // The local axis gives each leaf its own tint and phase without another instance buffer.
    material.Vertex_Definitions('varying vec3 vLilyTint;')
    material.Fragment_Definitions('varying vec3 vLilyTint;')
    material.Fragment_Before_Lights('surfaceAlbedo *= vLilyTint;')
    const sway = Settings.isDetalLevelHigh()
    if (sway) {
        material.AddUniform('lilyWave', 'vec2', null)
        material.onBindObservable.add(() => {
            const phase = performance.now() * .00108
            material.getEffect()?.setFloat2('lilyWave', Math.sin(phase), Math.cos(phase))
        })
    }
    material.Vertex_After_WorldPosComputed(`
        vec2 axis = normalize(finalWorld[0].xz);
        vLilyTint = mix(vec3(.48, .74, .83), vec3(1., .9, .63), .5 + .5 * axis.x);
        ${sway ? `
            float drift = dot(axis, lilyWave);
            worldPos.xz += vec2(.015, -.009) * drift;
            worldPos.y += .003 * drift;
            vPositionW = worldPos.xyz;
        ` : ''}
    `)
    mesh.material = material
    Lights.registerSharedLightMesh(mesh)
    mesh.onDisposeObservable.addOnce(() => Lights.unregisterSharedLightMesh(mesh))
    return mesh
}

function waterLevel(tile: MapBlock | undefined, sea: number | null) {
    if (!tile) return
    if (sea !== null && isSeaTile(tile, sea)) return sea
    if (tile.type === WATER_BLOCK_TYPE) return tile.height
}

export function lilyLayout(map: MapBlock[][], view: ContactShadowView, sea: number | null, low: boolean,
    sample?: SurfaceSample) {
    const pads: Matrix[] = []
    const bank = (x: number, z: number, level: number) => {
        for (const edge of TERRAIN_CARDINAL_EDGES) {
            const [dx, dz] = edge
            const tile = map[x + dx]?.[z + dz]
            if (tile && tile.type > 0 && tile.type < WATER_BLOCK_TYPE && tile.height >= level
                && tile.height <= level + 1 && !tile.stonePath && !tile.beigeStonePath) return edge
        }
    }
    // Check the whole footprint, including drift. The sea can meet a ramp within a submerged tile.
    const clear = (x: number, z: number, level: number, extent: number) => {
        for (const u of [x - extent, x + extent]) for (const v of [z - extent, z + extent]) {
            const tile = map[Math.round(u)]?.[Math.round(v)]
            if (waterLevel(tile, sea) !== level || tile.stonePath || tile.beigeStonePath) return false
            const bottom = sample?.(u, v) ?? outdoorSurfaceHeight(tile)
            if (bottom !== undefined && bottom > level - .035) return false
        }
        return true
    }
    const maxX = Math.min(map.length - 1, view.maxX), maxZ = Math.min(map[0]?.length - 1, view.maxZ)
    for (let x = Math.max(0, Math.ceil(view.minX)); x <= maxX; x++) {
        nextTile: for (let z = Math.max(0, Math.ceil(view.minZ)); z <= maxZ; z++) {
            const level = waterLevel(map[x][z], sea)
            if (level === undefined) continue
            const pick = FoliageManager.roll(x, z, 25800)
            if (pick >= (level === sea ? .16 : .21)) continue
            const edge = bank(x, z, level)
            if (!edge) continue
            // Compete with nearby shore sites even outside the viewport, leaving open stretches.
            for (let tx = x - 2; tx <= x + 2; tx++) for (let tz = z - 2; tz <= z + 2; tz++) {
                if (FoliageManager.roll(tx, tz, 25800) < pick && waterLevel(map[tx]?.[tz], sea) === level
                    && bank(tx, tz, level)) continue nextTile
            }
            const roll = (salt: number) => FoliageManager.roll(x, z, 25801 + salt)
            const count = 9 + Math.floor(roll(0) * 12)
            const phase = roll(1) * Math.PI * 2
            const scale = .74 + roll(2) * .36
            const inset = (level === sea ? .52 : .12) + .25 * roll(84)
            const start = pads.length
            for (let i = 0; i < (low ? Math.ceil(count * .6) : count); i++) {
                const salt = 3 + i * 4
                const angle = phase + i * 2.4 + roll(salt) * .48
                const distance = Math.sqrt(i) * (.19 + roll(salt + 1) * .105) * scale
                const along = Math.cos(angle) * distance
                const across = Math.sin(angle) * distance * .73 - inset
                const px = x + edge[0] * across - edge[1] * along, pz = z + edge[1] * across + edge[0] * along
                const size = (.098 + .09 * roll(salt + 2)) * scale * (1 - .62 * i / count)
                if (!clear(px, pz, level, size * 1.4 + .02)) continue
                const matrix = Matrix.RotationY(roll(salt + 3) * Math.PI * 2)
                matrix.scaleInPlace(size)
                matrix.setRowFromFloats(3, px, level + .012 + .0007 * i, pz, 1)
                pads.push(matrix)
            }
            if (pads.length - start < 3) pads.length = start
        }
    }
    return pads
}

export class WaterLilies {
    private mesh?: Mesh
    private map?: MapBlock[][]
    private key = ''

    constructor(private readonly parent: TransformNode) {}

    hide() {
        this.map = undefined
        this.mesh?.setEnabled(false)
    }

    render(map: MapBlock[][], view: ContactShadowView, revision: number, sea: number | null, sample?: SurfaceSample) {
        const key = [view.minX, view.minZ, view.maxX, view.maxZ, revision, sea].join('/')
        if (map === this.map && key === this.key) return
        this.map = map
        this.key = key
        const pads = lilyLayout(map, view, sea, Settings.isDetalLevelLow(), sample)
        if (pads.length) {
            this.mesh ??= lilyMesh(this.parent)
            updateWorldInstanceBuffers(this.mesh, pads, null)
        }
        this.mesh?.setEnabled(pads.length > 0)
    }
}
