import {Color3, Matrix, Mesh, TransformNode, Vector3, VertexData} from '@babylonjs/core'
import {Lights} from '@/babylon/scene/lights'
import {Settings} from '@/settings/settings'
import type {CrystalBlade, crystalPulse} from './cavernCrystalGrowth'
import type {CrystalGlow} from './cavernCrystalGlow'
import type {CavernWorldRenderer} from './cavernWorldRenderer'
import {updateWorldInstanceBuffers} from './worldInstanceBuffers'
import {createCavernRockMaterial} from './rockyCavern'
import {appendLooseCavernRock, buildCavernNormals} from './cavernDecoration'

type Pulse = ReturnType<typeof crystalPulse>

// Each flash starts on the main blade. Occasionally a neighbouring facet catches it a little later.
const arcTiming = `
    float interval = 1.7 + 1.025 * fract(cavernSurface.w * 1.585);
    float cycle = crystalTime / interval + cavernSurface.x * .159155;
    float seed = fract(floor(cycle) * .618034 + cavernSurface.x * .73);
    float facet = fract(crystalTint.w * 137.1 + seed);
    float delay = crystalTint.w == 1. ? 0. : .14 + facet * .84;
    float age = (fract(cycle) * interval - seed * .425 - delay) / .64;
    bladeUV.zw = vec2(crystalTint.w > .8 && (crystalTint.w == 1. || facet < .22) ? age : -1., seed + delay);
`

// Trace a bent filament around the hexagonal cross section, with a soft trailing glow.
const surfaceArc = `
    float age = bladeUV.z;
    if (bladeUV.x >= 0. && age > 0. && age < 1.) {
        float seed = bladeUV.w;
        float travel = h - mix(.12, 1.16, age);
        float fade = smoothstep(0., .14, age) * (1. - smoothstep(.72, 1., age));
        float wave = fade * (1. - smoothstep(0., .32, abs(travel + .07)));
        float angle = seed * 6.283185 + h * 1.34;
        float path = dot(bladeLocal.xz, vec2(cos(angle), sin(angle)));
        float bend = terrainProceduralNoise(vec2(h * 14., seed * 59.)) - .5;
        path += bend * .62 + .18 * (cloud - .7);
        float fork = abs(path + (h - .62) * 2.4 - bend * .29);
        float distanceToArc = min(abs(path), fork + 2. * max(0., abs(h - .73) - .14));
        float width = clamp(fwidth(path), .045, .48);
        float filament = (1. - smoothstep(0., width, distanceToArc)) * sqrt(.045 / width);
        float halo = 1. - smoothstep(0., .46, distanceToArc);
        rgb += wave * (bladeTint * (.10 + .44 * halo + .36 * rim)
            + mix(bladeTint, vec3(1.), .36) * filament * 1.12);
    }
`

function createBlade(parent: TransformNode) {
    const scene = parent.getScene()
    const mesh = new Mesh('cavern-crystal-blades', scene)
    mesh.parent = parent
    mesh.isPickable = false
    const positions: number[] = [], uvs: number[] = [], indices: number[] = []
    // Embed a fractured collar in each blade, using the cavern's own rock generator.
    appendLooseCavernRock(positions, indices, [], 9137, 0, -.13, 0, 1.29, .36, 74,
        {sides: 7, capWidth: .59, lean: .2})
    for (let i = 0; i < positions.length; i += 3) uvs.push(-1, -1)
    const normals = Array.from(buildCavernNormals(positions, indices))
    const foot: Vector3[] = [], shoulder: Vector3[] = []
    const tip = new Vector3(.21, 1, -.15)
    for (let i = 0; i < 6; i++) {
        const a = (i + .19) * Math.PI / 3
        const x = Math.cos(a), z = Math.sin(a)
        foot.push(new Vector3(x * .49, -.22, z * .49))
        shoulder.push(new Vector3(x, .68 + x * .065 - z * .035, z))
    }
    for (let i = 0; i < 6; i++) {
        const j = (i + 1) % 6, k = positions.length / 3
        const face = Vector3.Cross(shoulder[i].subtract(foot[i]), foot[j].subtract(foot[i])).normalize()
        const cap = Vector3.Cross(tip.subtract(shoulder[i]), shoulder[j].subtract(shoulder[i])).normalize()
        for (const v of [foot[i], foot[j], shoulder[i], shoulder[j], shoulder[i], shoulder[j], tip]) {
            positions.push(v.x, v.y, v.z)
        }
        for (const n of [face, face, face, face, cap, cap, cap]) normals.push(n.x, n.y, n.z)
        uvs.push(0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, .5, 2)
        indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 4, k + 5, k + 6)
    }
    const data = new VertexData()
    Object.assign(data, {positions, normals, indices})
    data.applyToMesh(mesh)
    // The feet use the same world-projected cavern atlases as the triangles they grow from.
    mesh.setVerticesData('bladeEdge', uvs, false, 2)
    const material = createCavernRockMaterial(scene, 15, 'simple')
    material.name = 'cavern-crystal'
    const parts = material.CustomParts
    const high = Settings.isDetalLevelHigh()
    const varyings = 'varying vec3 bladeTint, bladeLocal; varying vec4 bladeUV;'
    material.AddUniform('crystalTime', 'float', null)
    material.onBindObservable.add(() => material.getEffect()?.setFloat('crystalTime', Lights.staticLightFlickerTime))
    material.AddAttribute('crystalTint')
    material.AddAttribute('bladeEdge')
    material.Vertex_Definitions(parts.Vertex_Definitions + varyings + 'attribute vec4 crystalTint; attribute vec2 bladeEdge;')
    material.Vertex_MainBegin(parts.Vertex_MainBegin + `
        vCavernSurface.xw = vec2(0.);
        float breath = sin(crystalTime * cavernSurface.w + cavernSurface.x);
        bladeTint = crystalTint.rgb * (1. + .135 * breath);
        bladeUV = vec4(bladeEdge, 0., 0.);
        bladeLocal = position;
        ${high ? arcTiming : ''}
    `)
    material.Fragment_Definitions(parts.Fragment_Definitions + varyings)
    material.Fragment_Before_FragColor(parts.Fragment_Before_FragColor + `
        {
            float h = bladeLocal.y;
            float side = min(bladeUV.x, 1. - bladeUV.x) - max(bladeUV.y - 1., 0.) * .5;
            float seam = min(side, abs(bladeUV.y - 1.) * 2.);
            float rimWidth = max(.026, fwidth(seam));
            float rim = (1. - smoothstep(.0, rimWidth, seam)) * sqrt(.026 / rimWidth);
            float plane = .5 + .5 * dot(geometricNormalW, normalize(vec3(-.72,.94,.33)));
            vec2 q = vec2(bladeLocal.x + .43*bladeLocal.z, h*5. - .68*bladeLocal.x) + 2.1*geometricNormalW.xz;
            float cloud = terrainProceduralNoise(q*2.) + .42*terrainProceduralNoise(q*7.);
            float vein = abs(fract(q.y*.47 + .38*cloud + .23*abs(q.x)) - .5);
            float inclusion = (1. - smoothstep(.0,.026,vein)) * (.06 + .15*plane);
            float core = 1. - smoothstep(.0,.52,abs(h - .43 + .14*(cloud - .7)));
            float glow = .09 + .42*plane*plane + core*(.29 + .43*plane) + inclusion + .11*cloud;
            vec3 rgb = bladeTint * glow + (.5 + .5*bladeTint) * (rim*.29 + .19*pow(plane,6.) + .17*core*core + .095*cloud*cloud);
            ${high ? surfaceArc : ''}
            vec2 grainUV = vPositionW.xy + vPositionW.z * vec2(.71,-.58);
            float grain = terrainProceduralNoise(grainUV*13.) + .34*terrainProceduralNoise(grainUV*39.);
            float growth = smoothstep(.01,.43,h + .24*(grain - .67));
            if (bladeUV.x < 0.) growth *= .38;
            vec3 matrixRock = finalColor.rgb + bladeTint * (.065 + (.37 + .46*grain) * rock) * (.79 + .45*plane);
            finalColor.rgb = mix(matrixRock, rgb, growth);
        }
    `)
    mesh.material = material
    mesh.onDisposeObservable.addOnce(() => material.dispose())
    return mesh
}

export class CavernCrystalBatch {
    private mesh?: Mesh
    private readonly matrices: Matrix[] = []
    private readonly blades: CrystalBlade[] = []
    private readonly colors: Color3[] = []
    private readonly pulses: Pulse[] = []
    private readonly glow: CrystalGlow[] = []
    private tints = new Float32Array(0)
    private biomes = new Float32Array(0)
    private surfaces = new Float32Array(0)

    constructor(private parent: TransformNode) {}

    add(blades: CrystalBlade[], glow: CrystalGlow, pulse: Pulse) {
        this.glow.push(glow)
        for (const blade of blades) {
            this.matrices.push(blade.matrix)
            this.blades.push(blade)
            this.colors.push(glow.color)
            this.pulses.push(pulse)
        }
    }

    flush(terrain?: Pick<CavernWorldRenderer, 'setCrystalGlow'> | null) {
        terrain?.setCrystalGlow(this.glow)
        this.glow.length = 0
        const count = this.matrices.length
        if (!count) {
            this.mesh?.setEnabled(false)
            return
        }
        const mesh = this.mesh ??= createBlade(this.parent)
        const grow = this.tints.length < count * 4
        if (grow) {
            const capacity = Math.max(16, count, this.tints.length / 2)
            this.tints = new Float32Array(capacity * 4)
            this.biomes = new Float32Array(capacity * 3)
            this.surfaces = new Float32Array(capacity * 4)
        }
        for (let i = 0; i < count; i++) {
            const blade = this.blades[i], color = this.colors[i]
            this.tints[i*4] = color.r * blade.emission
            this.tints[i*4+1] = color.g * blade.emission
            this.tints[i*4+2] = color.b * blade.emission
            this.tints[i*4+3] = blade.emission
            blade.biome.toArray(this.biomes, i * 3)
            // Blades don't use the rock depth and contact channels. Reuse them for the cluster's pulse.
            this.surfaces[i*4] = this.pulses[i].phase
            this.surfaces[i*4+1] = blade.damp
            this.surfaces[i*4+2] = blade.slab
            this.surfaces[i*4+3] = this.pulses[i].speed
        }
        if (grow) {
            mesh.thinInstanceSetBuffer('crystalTint', this.tints, 4, false)
            mesh.thinInstanceSetBuffer('cavernBiome', this.biomes, 3, false)
            mesh.thinInstanceSetBuffer('cavernSurface', this.surfaces, 4, false)
        } else {
            mesh.thinInstanceBufferUpdated('crystalTint')
            mesh.thinInstanceBufferUpdated('cavernBiome')
            mesh.thinInstanceBufferUpdated('cavernSurface')
        }
        updateWorldInstanceBuffers(mesh, this.matrices, null)
        mesh.setEnabled(true)
        this.matrices.length = this.colors.length = this.blades.length = this.pulses.length = 0
    }
}
