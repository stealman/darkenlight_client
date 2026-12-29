import { SharedShadowDepthWrapper } from '@/babylon/scene/lighting/sharedShadowDepthWrapper'
import { Constants, Matrix, Mesh, Scene, ShaderMaterial, TransformNode,
    Vector2, Vector3, VertexData } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { FROSTMERE_WOOD_ALBEDO, FrostmereCampWood, MaterialEnum1, Materials } from '@/babylon/materials'
import { Lights } from '@/babylon/scene/lights'
import { Settings } from '@/settings/settings'
import { createCampfireWood } from './campfireWood'
import { Prefab } from '../worldRenderer'
import { terrainNoiseShader } from '../terrainNoiseShader'

const CAMPFIRE_FLAME_PROFILE = Vector2.Zero()
const TORCH_FLAME_HALF_WIDTH = 0.146
const TORCH_FLAME_HEIGHT = 1.06
const TORCH_FLAME_WRAP_DEPTH = 0.145
const TORCH_TIP_V = TORCH_FLAME_WRAP_DEPTH / TORCH_FLAME_HEIGHT

function createTorchBody() {
    const positions: number[] = [], indices: number[] = [], uvs: number[] = []
    const sections = 4
    const sides = 10
    for (let i = 0; i <= sections; i++) {
        const t = i / sections
        const bend = Math.sin(t * Math.PI)
        const centerX = bend * Math.sin(t * 6.28 + 0.35) * 0.23
        const centerZ = bend * Math.cos(t * 4.4 + 0.8) * 0.21
        const twist = t * 1.22 + Math.sin(t * 6.28) * 0.16
        for (let side = 0; side <= sides; side++) {
            const angle = side / sides * 2 * Math.PI + twist
            const radius = (0.49 - t * 0.13) * (1 + 0.10 * Math.sin(angle * 3 + t * 5))
            positions.push(Math.cos(angle) * radius + centerX, t - 0.5, Math.sin(angle) * radius + centerZ)
            uvs.push(side / sides, t)
            if (i === 0 || side === sides) continue
            const a = (i - 1) * (sides + 1) + side
            const b = a + sides + 1
            indices.push(a, a + 1, b, a + 1, b + 1, b)
        }
    }
    for (const end of [0, sections]) {
        const start = positions.length / 3
        for (let side = 0; side < sides; side++) {
            const offset = (end * (sides + 1) + side) * 3
            positions.push(positions[offset], positions[offset + 1], positions[offset + 2])
            const angle = side / sides * 2 * Math.PI
            uvs.push(2.5 + Math.cos(angle) * 0.47, 0.5 + Math.sin(angle) * 0.47)
        }
        for (let side = 1; side < sides - 1; side++) {
            if (end) indices.push(start, start + side, start + side + 1)
            else indices.push(start, start + side + 1, start + side)
        }
    }
    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    for (let i = 0; i <= sections; i++) {
        const start = i * (sides + 1) * 3
        const end = start + sides * 3
        const normal = new Vector3(normals[start] + normals[end], normals[start + 1] + normals[end + 1],
            normals[start + 2] + normals[end + 2]).normalize()
        normal.toArray(normals, start)
        normal.toArray(normals, end)
    }
    const data = new VertexData()
    data.positions = positions
    data.indices = indices
    data.normals = normals
    data.uvs = uvs
    return data
}

function createWoodBody(mesh: Mesh, torch = false) {
    const data = torch ? createTorchBody() : createCampfireWood()
    data.applyToMesh(mesh)
    const scene = mesh.getScene()
    const block = Materials.blockMat1!
    const material = new PBRCustomMaterial(torch ? 'torchBark' : 'campfireBark', scene)
    material.albedoTexture = block.albedoTexture
    material.bumpTexture = block.bumpTexture
    material.metallic = 0
    material.roughness = 0.93
    material.directIntensity = block.directIntensity
    material.usePhysicalLightFalloff = block.usePhysicalLightFalloff
    material.maxSimultaneousLights = block.maxSimultaneousLights
    material.AddAttribute('uvc')
    const cut = MaterialEnum1.WOOD_CUT.uv
    const varyings = 'varying vec4 vLog;' + (torch ? '' : 'varying vec2 vGrain; varying float vColdLogs;')
    material.Vertex_Definitions('attribute vec2 uvc; ' + varyings)
    material.Vertex_Before_PositionUpdated(`
        vec2 barkCell = uvc;
        ${torch ? '' : `
            vColdLogs = 1.0 - step(0.0, uvc.y);
            barkCell.y = abs(uvc.y);
        `}
        bool campWood = distance(barkCell, vec2(${FrostmereCampWood.pale.x}, ${FrostmereCampWood.pale.y})) < 0.01;
        vec2 cutCell = campWood ? vec2(${FrostmereCampWood.cut.x}, ${FrostmereCampWood.cut.y}) : vec2(${cut.x}, ${cut.y});
        vec2 cell = uv.x > 1.0 && uv.x < 3.0 ? cutCell : barkCell;
        uvUpdated = cell + vec2(0.07) + vec2(mod(uv.x, 2.0), uv.y) * 0.86;
        ${torch ? '' : 'vGrain = uv;'}
        vLog = vec4(position, campWood ? ${FROSTMERE_WOOD_ALBEDO} : 1.0);
    `)
    material.Fragment_Definitions(`${varyings} ${terrainNoiseShader}`)
    material.Fragment_Before_Lights(torch ? `
        float torchChar = 0.0;
        if (torchHighDetail > 0.5) {
            float bark = terrainProceduralNoise(vLog.xz * 9.0 + vLog.y * 8.0);
            torchChar = smoothstep(0.20, 0.46, vLog.y + (bark - 0.5) * 0.16);
        }
        surfaceAlbedo *= mix(vec3(0.75, 0.66, 0.53), vec3(0.095, 0.067, 0.047), torchChar);
    ` : `
        bool coal = vGrain.x > 3.0;
        bool cutFace = vGrain.x > 1.0 && !coal;
        vec2 grain = vec2(mod(vGrain.x, 2.0), vGrain.y);
        vec2 grainScale = coal ? vec2(3.0) : (cutFace ? vec2(5.0) : vec2(15.0, 6.0));
        vec2 q = grain * grainScale + vLog.xz * 3.0;
        float ash = terrainProceduralNoise(q * 4.7);
        float burn = terrainProceduralNoise(q * 0.63);
        float distanceToFire = length(vLog.xz) + (burn - 0.5) * 0.095;
        float charred = coal ? 1.0 : 1.0 - smoothstep(0.147, 0.3, distanceToFire);
        charred = max(charred, vColdLogs * (0.72 + 0.28 * burn));
        vec3 barkTint = cutFace ? vec3(0.82, 0.52, 0.29) : vec3(0.65, 0.43, 0.27);
        vec3 carbon = mix(vec3(0.009, 0.006, 0.005), vec3(0.067, 0.059, 0.055), ash * ash);
        surfaceAlbedo = mix(surfaceAlbedo * barkTint * vLog.w, carbon + surfaceAlbedo * 0.052, charred);
    `)
    if (torch) {
        material.AddUniform('torchHighDetail', 'float', 1)
        material.AddUniform('torchEmberTime', 'float', 1)
        material.Fragment_Before_FinalColorComposition(`
            if (torchChar > 0.25) {
                vec2 grainUV = (vLog.xz + vec2(0.64, -0.38) * vLog.y) * 17.0;
                float grain = terrainProceduralNoise(grainUV);
                float heat = smoothstep(0.58, 0.82, grain) * torchChar;
                float pulse = 0.7 + 0.3 * sin(torchEmberTime * 4.3 + grain * 8.1
                    + terrainProceduralNoise(vPositionW.xz) * 6.28);
                finalEmissive += vec3(0.83, 0.16, 0.017) * heat * pulse;
            }
        `)
        material.onBindObservable.add(boundMesh => {
            const effect = boundMesh.subMeshes[0]?.effect
            effect?.setFloat('torchHighDetail', Settings.isDetalLevelHigh() ? 1 : 0)
            effect?.setFloat('torchEmberTime', performance.now() * 0.001)
        })
    } else {
        material.AddUniform('emberTime', 'float', 1)
        material.Fragment_Before_FinalColorComposition(`
            // Break the charcoal into plates with longer fissures along the grain.
            float detail = 1.0 - smoothstep(0.35, 1.15, length(fwidth(q)));
            q += vec2(terrainProceduralNoise(q * 1.8), terrainProceduralNoise(q + 7.0)) * 0.72 + ash * 0.23;
            q.y += terrainHash(vec2(floor(q.x), 7.0));
            vec2 seam = abs(fract(q + 0.5) - 0.5);
            float cracks = 1.0 - smoothstep(0.012, 0.115, min(seam.x, seam.y * 1.6));
            float pulse = 0.76 + 0.24 * sin(emberTime * 2.8 + burn * 13.0 + dot(vPositionW.xz, vec2(2.4, 3.2)));
            float heat = charred * charred * smoothstep(0.43, 0.87, burn + ash * 0.27) * pulse;
            float glow = heat * (mix(0.16, cracks, detail) + (coal ? 0.19 : 0.024));
            finalEmissive += (1.0 - vColdLogs) * (vec3(1.31, 0.086, 0.005) * glow + vec3(0.45, 0.25, 0.018) * glow * glow
                + vec3(0.039, 0.009, 0.001) * (1.0 - charred) * (0.32 + burn));
        `)
        material.onBindObservable.add(boundMesh =>
            boundMesh.subMeshes[0]?.effect?.setFloat('emberTime', performance.now() * 0.001))
    }
    material.shadowDepthWrapper = new SharedShadowDepthWrapper(material, scene, {standalone: true})
    mesh.material = material
    mesh.receiveShadows = true
    Lights.registerSharedLightMesh(mesh)
    Lights.addShadowCaster(mesh, true, true, false, true, undefined, false, torch)
}

const fireVertex = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    attribute vec2 uvc;
    uniform mat4 viewProjection;
    #include<instancesDeclaration>
    varying vec2 vUV;
    varying float vPhase;
    varying float vFireFront;
    varying float vFireProfile;
    void main() {
        #include<instancesVertex>
        vUV = vec2(mod(uv.x, 2.0), uv.y);
        vFireProfile = uvc.x;
        vPhase = dot(finalWorld[3].xz, vec2(0.731, 0.527)) + (1.0 - vFireProfile) * floor(uv.x * 0.5) * 2.36;
        // Project the camera-facing world direction onto this flame plane.
        vec2 axis = position.xz * sign(vUV.x - 0.5);
        vec2 worldAxis = (finalWorld * vec4(axis.x, 0.0, axis.y, 0.0)).xz;
        vFireFront = dot(normalize(worldAxis), vec2(-0.7071));
        vec3 flamePosition = position;
        if (vFireProfile > 0.5) {
            // Follow the shaft below its tip, then straighten into a rising flame.
            flamePosition.y -= ${TORCH_TIP_V};
            float belowTip = max(0.0, -flamePosition.y * ${TORCH_FLAME_HEIGHT});
            float follow = belowTip * smoothstep(0.0, 0.045, belowTip);
            flamePosition.z -= follow * uvc.y / ${TORCH_FLAME_HALF_WIDTH};
        }
        gl_Position = viewProjection * finalWorld * vec4(flamePosition, 1.0);
    }
`

const fireFragment = (code: string) => `
    precision highp float;
    uniform float time;
    varying vec2 vUV;
    varying float vPhase;
    varying float vFireFront;
    varying float vFireProfile;
    ${terrainNoiseShader}
    void main() { ${code} }
`

const coalFragment = fireFragment(`
    vec2 p = vUV * 2.0 - 1.0;
    float edge = length(p) + 0.14 * terrainProceduralNoise(p * 8.0);
    if (edge > 0.99) discard;
    // Distances to the two nearest coal centres delineate small glowing seams.
    vec2 q = p * 8.8 + vec2(terrainProceduralNoise(p * 33.0), terrainProceduralNoise(p * 37.0 + 7.0)) * 0.43;
    vec2 cell = floor(q);
    float d1 = 5.0, d2 = 5.0, seed = 0.0;
    for (int x = -1; x <= 1; ++x) {
        for (int y = -1; y <= 1; ++y) {
            vec2 c = cell + vec2(float(x), float(y));
            vec2 jitter = vec2(terrainHash(c + 71.0), terrainHash(c - 39.0));
            float d = length(q - c - 0.17 - jitter * 0.66);
            if (d < d1) { d2 = d1; d1 = d; seed = jitter.x; }
            else d2 = min(d2, d);
        }
    }
    float ash = terrainProceduralNoise(p * 64.0);
    float pulse = 0.60 + 0.40 * sin(time * (1.1 + seed * 1.7) + vPhase + seed * 21.0);
    float heat = pulse * (1.0 - smoothstep(0.30, 0.98, edge));
    float seams = (1.0 - smoothstep(0.035, 0.17, d2 - d1)) * heat * smoothstep(0.18, 0.65, ash);
    vec3 charcoal = mix(vec3(0.033, 0.027, 0.024), vec3(0.16, 0.13, 0.11), ash * (0.62 + seed * 0.38));
    vec3 glow = vec3(0.92, 0.20, 0.028) * (seams * 0.86 + heat * seed * seed * 0.27);
    vec3 coldAsh = mix(vec3(0.025, 0.024, 0.023), vec3(0.12, 0.114, 0.108), ash * (0.6 + seed * 0.4));
    gl_FragColor = vec4(vFireProfile < -0.5 ? coldAsh : charcoal + glow, 1.0);
`)

const flameFragment = fireFragment(`
    float y = vUV.y;
    float t = time + vPhase * 0.71;
    float x = vUV.x * 2.0 - 1.0;
    float flame = 0.0;
    bool torch = vFireProfile > 0.5;
    float wrap = torch ? 1.0 - smoothstep(0.045, 0.23, y) : 0.0;
    x /= 1.0 - wrap * 0.30;
    for (int i = 0; i < 5; ++i) {
        if (torch && i >= 3) break;
        float n = float(i);
        float wander = terrainProceduralNoise(vec2(t * 0.84, n * 7.31 + vPhase)) - 0.5;
        float gust = terrainProceduralNoise(vec2(t * 1.37, n * 5.83 - vPhase)) - 0.5;
        float stretch = sin(t * (6.8 + n * 0.79) + n * 2.3);
        float flutter = sin(t * (10.7 + n * 1.31) - n * 3.1);
        float height = 0.57 + stretch * 0.17 + flutter * 0.07 + gust * 0.16;
        float h = y / height;
        float base = torch ? (n - 1.0) * mix(0.22, 0.48, wrap) + wander * mix(0.31, 0.13, wrap)
            : (i == 4 ? vFireFront * 0.25 : (n - 1.5) * 0.25 + vFireFront * 0.08) + wander * 0.47;
        float drift = sin(h * 4.3 - t * 8.2 + n * 2.7) * (0.04 + h * 0.14) + gust * h * 0.12;
        float taper = torch ? 0.45 - h * 0.34 : 0.32 - h * 0.25;
        float width = max(0.013, taper * (0.91 + gust * 0.28 + n * 0.042));
        float rip = terrainProceduralNoise(vec2(x * 5.0 + n * 7.0, y * 7.0 - t * 8.6)) - 0.5;
        float body = 1.0 - smoothstep(0.20, 1.0, abs(x - base - drift + rip * h * 0.34) / width);
        body *= smoothstep(0.0, torch ? 0.11 : 0.057, y) * (1.0 - smoothstep(0.58, 1.0, h));
        flame = max(flame, body);
    }
    float core = flame * (1.0 - smoothstep(0.06, 0.48, y)) * (1.0 - wrap * 0.45);
    vec3 color = mix(vec3(0.98, 0.21, 0.024), vec3(1.0, 0.84, 0.32), clamp(core * 1.45, 0.0, 1.0));
    color = mix(color, vec3(1.0, 0.98, 0.75), smoothstep(0.58, 0.96, core));
    // Continuous yaw can turn a flame plane edge-on, leaving a bright vertical line.
    if (!torch) flame *= 1.0 - smoothstep(0.94, 0.999, abs(vFireFront));
    gl_FragColor = vec4(color, flame * (0.49 + core * 0.31));
`)

const sparksVertex = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 view, projection;
    uniform float time;
    #include<instancesDeclaration>
    varying vec2 vUV;
    varying float vAge;
    ${terrainNoiseShader}
    void main() {
        #include<instancesVertex>
        float seed = position.z + dot(finalWorld[3].xz, vec2(0.37, 0.71));
        float clock = time * (0.56 + terrainHash(vec2(seed, 1.0)) * 0.31) + seed * 0.71;
        // Retain a slot on the GPU, but choose new timing and motion each time it emits.
        vec2 emission = vec2(seed, floor(clock));
        float delay = terrainHash(emission + vec2(0.0, 13.0)) * 0.18;
        float lifetime = 0.58 + terrainHash(emission + vec2(21.0, 0.0)) * 0.23;
        float age = clamp((fract(clock) - delay) / lifetime, 0.0, 1.0);
        vec2 start = vec2(terrainHash(emission + 2.0), terrainHash(emission + 3.0)) - 0.5;
        vec2 direction = vec2(terrainHash(emission + 4.0), terrainHash(emission + 5.0)) - 0.5;
        float height = age * (0.90 + terrainHash(emission + 6.0) * 0.43);
        float curl = sin(age * 8.0 + terrainHash(emission + 7.0) * 6.28) * age * 0.055;
        vec2 drift = start * 0.23 + age * direction * vec2(0.47, 0.33) + vec2(curl, 0.0);
        vec3 flight = vec3(drift.x, 0.15 + height, drift.y);
        vec4 viewPos = view * finalWorld * vec4(flight, 1.0);
        float size = length(finalWorld[0].xyz) * (0.012 + terrainHash(emission + 8.0) * 0.008) * 0.85;
        viewPos.xy += position.xy * size * vec2(1.0, 1.9);
        vUV = uv;
        vAge = age;
        gl_Position = projection * viewPos;
    }
`
const sparksFragment = `
    precision highp float;
    varying vec2 vUV;
    varying float vAge;
    void main() {
        float d = length(vUV * 2.0 - 1.0);
        float glow = smoothstep(0.0, 0.13, vAge) * (1.0 - smoothstep(0.41, 0.96, vAge));
        vec3 ember = mix(vec3(1.0, 0.50, 0.085), vec3(0.82, 0.18, 0.025), smoothstep(0.10, 0.80, vAge));
        gl_FragColor = vec4(ember, glow * (1.0 - smoothstep(0.1, 0.96, d)));
    }
`

function createEffect(mesh: Mesh, kind: 'coal' | 'flame' | 'sparks') {
    const positions: number[] = [], uvs: number[] = [], indices: number[] = []
    const count = kind === 'coal' ? 1 : kind === 'flame' ? 3 : 28
    const rows = kind === 'flame' ? [0, 0.068, TORCH_TIP_V, 1] : [0, 1]
    for (let i = 0; i < count; i++) {
        const start = positions.length / 3
        const angle = Math.PI * i / count
        for (const [row, v] of rows.entries()) {
            for (const u of [0, 1]) {
                const x = u * 2 - 1
                if (kind === 'coal') positions.push(x, 0, v * 2 - 1)
                else if (kind === 'flame') positions.push(x * Math.cos(angle), v, x * Math.sin(angle))
                else positions.push(x, v * 2 - 1, i + 1)
                uvs.push(kind === 'flame' ? u + 2 * i : u, v)
            }
            if (row > 0) {
                const a = start + (row - 1) * 2
                indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
            }
        }
    }
    const data = new VertexData()
    data.positions = positions
    data.indices = indices
    data.uvs = uvs
    data.applyToMesh(mesh)
    const additive = kind !== 'coal'
    const material = new ShaderMaterial(mesh.name, mesh.getScene(), {
        vertexSource: kind === 'sparks' ? sparksVertex : fireVertex,
        fragmentSource: kind === 'sparks' ? sparksFragment : kind === 'coal' ? coalFragment : flameFragment,
    }, {attributes: kind !== 'sparks' ? ['position', 'uv', 'uvc'] : ['position', 'uv'],
        uniforms: ['world', 'viewProjection', 'view', 'projection', 'time'],
        needAlphaBlending: additive})
    material.backFaceCulling = false
    if (additive) {
        material.alphaMode = Constants.ALPHA_ADD
        material.disableDepthWrite = true
    }
    material.onBindObservable.add(() => material.getEffect()?.setFloat('time', performance.now() * 0.001))
    mesh.material = material
}

const hotCoals = Vector2.Zero()
const coldCoals = new Vector2(-1, 0)

export const StaticFireBatches = {
    logs: null as Prefab | null,
    torchBodies: null as Prefab | null,
    coal: null as Prefab | null,
    flame: null as Prefab | null,
    sparks: null as Prefab | null,

    initialize(scene: Scene, parent: TransformNode) {
        const batch = (name: string, build: (mesh: Mesh) => void) => {
            const mesh = new Mesh(name, scene)
            mesh.parent = parent
            mesh.isPickable = false
            mesh.alwaysSelectAsActiveMesh = true
            mesh.setEnabled(false)
            build(mesh)
            return new Prefab(mesh)
        }
        this.logs = batch('campfireLogs', mesh => createWoodBody(mesh))
        this.torchBodies = batch('torchBodies', mesh => createWoodBody(mesh, true))
        this.coal = batch('campfireCoals', mesh => createEffect(mesh, 'coal'))
        this.flame = batch('campfireFlame', mesh => createEffect(mesh, 'flame'))
        this.sparks = batch('campfireSparks', mesh => createEffect(mesh, 'sparks'))
    },

    clear() {
        for (const batch of [this.logs, this.torchBodies, this.coal, this.flame, this.sparks]) batch?.clearMatrices()
    },

    flush() {
        for (const batch of [this.logs, this.torchBodies, this.coal, this.flame, this.sparks]) {
            if (!batch) continue
            batch.setThinInstanceBuffers()
            batch.mesh.setEnabled(batch.matrices.length > 0)
        }
    },

    addCampfire(x: number, y: number, z: number, scale: number, rotation: number, burning: boolean) {
        this.coal!.matrices.push(Matrix.Scaling(0.41 * scale, 1, 0.41 * scale)
            .multiply(Matrix.RotationY(rotation)).setTranslationFromFloats(x, y + 0.018 * scale, z))
        this.coal!.uvData.push(burning ? hotCoals : coldCoals)
        if (!burning) return
        this.addFlame(x, y + 0.092 * scale, z, 0.37 * scale, 1.18 * Math.pow(scale, 0.73), rotation)
        if (Settings.isDetalLevelHigh()) {
            this.sparks!.matrices.push(Matrix.Scaling(scale, Math.sqrt(scale), scale).setTranslationFromFloats(x, y, z))
        }
    },

    addTorchFlame(body: Matrix) {
        const m = body.m
        const horizontal = Math.hypot(m[4], m[6])
        const rotation = horizontal > 0 ? Math.atan2(m[4], m[6]) : Math.atan2(m[8], m[10])
        const lean = horizontal / Math.max(Math.abs(m[5]), horizontal * 0.78, 0.0001)
        this.addFlame(m[12] + m[4] * 0.5, m[13] + m[5] * 0.5, m[14] + m[6] * 0.5,
            TORCH_FLAME_HALF_WIDTH, TORCH_FLAME_HEIGHT, rotation, new Vector2(1, lean))
    },

    addFlame(x: number, y: number, z: number, halfWidth: number, height: number, rotation: number,
        profile = CAMPFIRE_FLAME_PROFILE) {
        this.flame!.matrices.push(Matrix.Scaling(halfWidth, height, halfWidth)
            .multiply(Matrix.RotationY(rotation)).setTranslationFromFloats(x, y, z))
        this.flame!.uvData.push(profile)
    },

    addTorch(matrix: Matrix, bark: Vector2) {
        this.torchBodies!.matrices.push(matrix)
        this.torchBodies!.uvData.push(bark)
    },

    addWood(matrix: Matrix, bark: Vector2, burning: boolean) {
        this.logs!.matrices.push(matrix)
        // Use the sign of the atlas row to keep cold logs in the same instance batch.
        this.logs!.uvData.push(burning ? bark : new Vector2(bark.x, -bark.y))
    },
}
