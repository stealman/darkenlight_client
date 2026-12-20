import { ArcRotateCamera, Matrix, Mesh, Vector2, Vector4, VertexData } from '@babylonjs/core'
import type { Scene, TransformNode } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { Settings } from '@/settings/settings'
import { MyPlayer } from '@/data/myPlayer'
import { Lights } from '@/babylon/scene/lights'
import { updateTreeWind, WIND_FULL_RADIUS_SQUARED, WIND_RADIUS_SQUARED } from '../foliageMotion'
import { createMergedShadowSource } from '../mergedSunShadowProxies'
import { Prefab } from '../worldRenderer'
import model from '../statics/greyveinThorn.json'
import { TREE_BARK_SAMPLE, treeBarkTextures } from './treeBark'
import { configureTreeReveal, TREE_REVEAL_COVERAGE } from './treeReveal'

function smoothUnit(t: number) {
    t = Math.max(0, Math.min(1, t))
    return t * t * (3 - 2 * t)
}

// Each sample is a branch midpoint and its broadside area in world units.
// Weight the actual limbs instead of counting the empty space between them.
export function thornOpacity(clip: Matrix, projection: Matrix, previous: number, elapsedMs: number) {
    const m = clip.m, samples = model.coverage
    let area = 0
    for (let i = 0; i < samples.length; i += 4) {
        const x = samples[i], y = samples[i + 1], z = samples[i + 2]
        const w = x * m[3] + y * m[7] + z * m[11] + m[15]
        if (w <= 0) continue
        const u = x * m[0] + y * m[4] + z * m[8] + m[12]
        const v = x * m[1] + y * m[5] + z * m[9] + m[13]
        const edge = Math.max(Math.abs(u), Math.abs(v)) / w
        if (edge >= 1.05) continue
        area += samples[i + 3] * smoothUnit((1.05 - edge) / .46) / (w * w)
    }
    // Clip space spans [-1, 1] on each axis. Fade faster on approach than on exit.
    const fraction = area * Math.abs(projection.m[0] * projection.m[5]) * .25
    const target = 1 - .40 * smoothUnit((fraction - .018) / .051)
    if (Math.abs(target - previous) < .001) return target
    return target + (previous - target) * Math.exp(-elapsedMs / (target < previous ? 115 : 240))
}

function createGeometry(mesh: Mesh) {
    // Blender stores millimetres, signed normal bytes, then axial UV, shade and material.
    const positions: number[] = [], normals: number[] = [], surface: number[] = []
    const v = model.vertices
    for (let i = 0; i < v.length; i += 10) {
        positions.push(v[i] / 1000, v[i + 1] / 1000, v[i + 2] / 1000)
        normals.push(v[i + 3] / 127, v[i + 4] / 127, v[i + 5] / 127)
        surface.push(v[i + 6] / 512, v[i + 7] / 512, v[i + 8] / 100, v[i + 9])
    }
    const data = new VertexData()
    Object.assign(data, {positions, normals, indices: model.indices})
    data.applyToMesh(mesh)
    mesh.setVerticesData('thornSurface', surface, false, 4)
    // Rings on the same braid share a phase. Zero drop pins wood, silk and both ends of loops.
    const swing = new Float32Array(positions.length / 3 * 2)
    const rings = model.vines
    for (let i = 0; i < rings.length; i += 4) {
        const first = rings[i], end = first + rings[i + 1]
        for (let j = first; j < end; j++) {
            swing[j * 2] = rings[i + 3] * .001
            swing[j * 2 + 1] = rings[i + 2] * 2.4
        }
    }
    mesh.setVerticesData('thornSwing', swing, false, 2)
}

function createThornMaterial(scene: Scene, player: Vector4, target: Vector4, feather: Vector2, wind: Vector4) {
    const material = new PBRCustomMaterial('greyveinThorn', scene)
    material.metallic = 0
    material.roughness = 0.96
    material.usePhysicalLightFalloff = false
    material.AddAttribute('thornSurface')
    material.AddAttribute('thornSwing')
    material.AddUniform('thornWind', 'vec4', wind)
    material.AddUniform('thornBark', 'sampler2D', treeBarkTextures(scene).color)
    material.AddAttribute('thornFade')
    configureTreeReveal(material, player, target, feather, 'vThornAlpha')
    // The buttresses and raised bark overlap the trunk. Blend only the nearest
    // surface, otherwise every intersecting ridge adds another stripe of alpha.
    material.needDepthPrePass = true
    const varyings = 'varying vec4 vThorn; varying float vThornAlpha;'
    material.Vertex_Definitions(`attribute vec4 thornSurface; attribute vec2 thornSwing; attribute float thornFade; ${varyings}`)
    material.Vertex_MainBegin(`
        vThorn = thornSurface;
        vThornAlpha = thornFade * mix(1.0, .32, step(1.5, thornSurface.w));
    `)
    material.Vertex_After_WorldPosComputed(`
        if (thornWind.w > 0.0 && thornSwing.x > 0.0) {
            vec2 root = finalWorld[3].xz;
            vec2 delta = root - thornWind.xy;
            float strength = thornWind.w * (1.0 - smoothstep(${WIND_FULL_RADIUS_SQUARED.toFixed(2)},
                ${WIND_RADIUS_SQUARED.toFixed(2)}, dot(delta, delta)));
            if (strength > 0.0) {
                float drop = thornSwing.x;
                float phase = thornWind.z * 1.08 - dot(root, vec2(.76, -.36)) - .58 * drop;
                float sway = sin(phase + .63 * sin(thornSwing.y));
                float curl = sin(1.81 * phase + thornSwing.y - .37 * drop);
                vec2 tilt = strength * vec2(.068 * sway + .016 * curl, -.035 * sway + .021 * curl);
                worldPos.xz += tilt * drop;
                worldPos.y += .5 * drop * dot(tilt, tilt);
                vPositionW = worldPos.xyz;
            }
        }
    `)
    material.Fragment_Definitions(`${varyings}
        ${TREE_BARK_SAMPLE}
        ${TREE_REVEAL_COVERAGE}
    `)
    material.Fragment_Before_Lights(`
        vec3 bark = treeBarkSample(thornBark, vThorn.xy, 0.25);
        vec3 wood = mix(bark * bark, vec3(dot(bark * bark, vec3(.22,.71,.07))), .42);
        vec3 vine = vec3(.033, .039, .020) * (.58 + bark.g);
        surfaceAlbedo = mix(wood * vec3(.36,.39,.42), vine, step(.5, vThorn.w)) * vThorn.z;
        if (vThorn.w > 1.5) surfaceAlbedo = vec3(.23,.26,.29);
    `)
    return material
}

export const GreyveinThornBatch = {
    prefab: null as Prefab | null,
    shadow: undefined as ReturnType<typeof createMergedShadowSource>,
    instances: [] as {opacity: number}[],
    reveal: {player: Vector4.Zero(), target: Vector4.Zero(), feather: Vector2.Zero(), mesh: null as Mesh | null},

    initialize(scene: Scene, parent: TransformNode) {
        const mesh = new Mesh('greyveinThorn', scene)
        mesh.parent = parent
        mesh.isPickable = false
        mesh.alwaysSelectAsActiveMesh = true
        mesh.receiveShadows = Settings.isShadowsEnabled()
        mesh.setEnabled(false)
        createGeometry(mesh)
        this.shadow = mesh.receiveShadows ? createMergedShadowSource(mesh, parent, true, {
            positions: Float32Array.from(model.shadow.positions, mm => mm / 1000),
            indices: model.shadow.indices,
        }) : undefined
        const {player, target, feather} = this.reveal
        this.reveal.mesh = mesh
        player.z = target.z = 0
        const wind = Vector4.Zero()
        const material = createThornMaterial(scene, player, target, feather, wind)
        mesh.material = material
        const prefab = this.prefab = new Prefab(mesh, false)
        const instances = this.instances = [] as {opacity: number}[]
        const worldClip = Matrix.Identity(), clip = Matrix.Identity()
        let fades = new Float32Array(0)
        const observer = scene.onBeforeCameraRenderObservable.add(camera => {
            if (!mesh.isEnabled() || !instances.length) return
            const center = MyPlayer.myChar?.pos ?? (camera instanceof ArcRotateCamera ? camera.target : null)
            updateTreeWind(wind, Settings.isDetalLevelHigh() && !Lights.indoor ? center : null)
            mesh.getWorldMatrix().multiplyToRef(scene.getTransformMatrix(), worldClip)
            const elapsed = scene.getEngine().getDeltaTime()
            const projection = camera.getProjectionMatrix()
            const grow = fades.length < instances.length
            if (grow) fades = new Float32Array(instances.length)
            let changed = false
            for (let i = 0; i < instances.length; i++) {
                prefab.matrices[i].multiplyToRef(worldClip, clip)
                const tree = instances[i]
                const alpha = Math.fround(thornOpacity(clip, projection, tree.opacity, elapsed))
                tree.opacity = alpha
                if (fades[i] !== alpha) {
                    fades[i] = alpha
                    changed = true
                }
            }
            if (grow) mesh.thinInstanceSetBuffer('thornFade', fades, 1, false)
            else if (changed) mesh.thinInstanceBufferUpdated('thornFade')
        })
        mesh.onDisposeObservable.addOnce(() => {
            scene.onBeforeCameraRenderObservable.remove(observer)
            if (this.reveal.mesh === mesh) this.reveal.mesh = null
            material.dispose()
        })
    },

    add(matrix: Matrix, tree: {opacity: number}) {
        this.prefab!.matrices.push(matrix)
        this.instances.push(tree)
    },

    clear() {
        this.instances.length = 0
        this.prefab?.clearMatrices()
    },

    flush() {
        if (!this.prefab) return
        const {mesh, matrices} = this.prefab
        this.prefab.setThinInstanceBuffers()
        this.shadow?.flush(this.prefab.matrixBuffer, matrices.length)
        // All detail levels share a vertex buffer and the trunk-first index order.
        if (matrices.length) mesh.subMeshes[0].indexCount = 3 * model.counts[Settings.detailLevel.level - 1]
        mesh.setEnabled(matrices.length > 0)
    },
}
