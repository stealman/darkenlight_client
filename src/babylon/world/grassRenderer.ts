import { Matrix, Mesh, RawTexture, Texture, Vector2, Vector4, VertexData } from '@babylonjs/core'
import type { Camera, Scene, TransformNode, Vector3 } from '@babylonjs/core'
import { PBRCustomMaterial } from '@babylonjs/materials'
import { FoliageManager, GRASS_ROOT_INSET } from '@/babylon/world/foliageManager'
import { updateWorldInstanceBuffers } from '@/babylon/world/worldInstanceBuffers'
import { createGrassContactShade, GRASS_CONTACT_TRIANGLES } from './grassContactShade'
import { FOLIAGE_BEND_IN_SECONDS, FOLIAGE_TRAIL_SECONDS } from './foliageMotion'

export type GrassTuft = {matrix: Matrix, tone: 0 | 1 | 2, snowed?: boolean, forced?: boolean}
export type GrassDetail = 'high' | 'medium' | 'low'
export const GAME_GRASS_ENABLED = true // Toggle for the FPS comparison.
export const GRASS_MAX_BEND = 0.45

const BUDGETS = {high: 25_000, medium: 15_000, low: 5_000}
const DISTANCE_DETAIL = {high: 0, medium: 1, low: 2}
const BLADE_ROWS = [[0, 0.36, 0.72], [0, 0.36, 0.72], [0, 0.56]] as const
const HEAD_BASE = 0.65
const SHAPES = [
    {height: 0.96, width: 0.047, bend: 0.28, spread: 0.08, stalks: 2},
    {height: 0.86, width: 0.053, bend: 0.35, spread: 0.10, stalks: 0},
    {height: 1.06, width: 0.039, bend: 0.29, spread: 0.07, stalks: 1},
    // Only the arching stems emerge from the snow.
    {height: 1.3, width: 0, bend: 0.48, spread: 0.09, stalks: 3},
    {height: 1.08, width: 0, bend: 0.38, spread: 0.06, stalks: 2},
]
const FIRST_SNOW_SHAPE = SHAPES.findIndex(shape => !shape.width)
const WINTER_ROWS = [[0, .36, HEAD_BASE, .85, 1], [0, .44, HEAD_BASE, 1], [0, HEAD_BASE, 1]] as const

// R holds leaf fibres. GBA hold the relief, ripeness and silhouette of a seed head.
// Draw overlapping husks from the tip down so each pair shades the one above.
function createBladeTexture(scene: Scene) {
    const width = 32, height = 128
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
        const drift = 0.6 * Math.sin(y * 0.075) + 0.28 * Math.sin(y * 0.19)
        for (let x = 0; x < width; x++) {
            const side = x + 0.5 - width / 2
            const across = side + drift
            const rib = Math.max(0, 1 - Math.abs(across) / 2.4)
            const edge = Math.max(0, Math.abs(across) - 13) / 3
            const strand = Math.round(x + drift)
            const fibre = FoliageManager.roll(strand, 0, 342) * 55
                + FoliageManager.roll(strand, y >> 4, 343) * 44 + FoliageManager.roll(x, y, 344) * 24
            const i = (y * width + x) * 4
            pixels[i] = (across < 0 ? 35 : 85) + fibre + 90 * rib + 52 * edge
            const distance = Math.abs(side)
            pixels[i + 1] = 125
            if (distance < 1.6 && y < 102) pixels[i + 3] = 255
            for (let row = 7; row >= 0; row--) {
                const seed = FoliageManager.roll(row, Math.sign(side), 345)
                const t = (y - row * 12 - (side > 0 ? 6 : 0) - 4 * seed) / 23
                if (t <= 0 || t >= 1.35 + seed * 0.55) continue
                const span = (7 + 4 * seed) * (1 - 0.72 * (row / 7) ** 3)
                const axis = span * (t < 1 ? t * (1.4 - 0.4 * t) : 1 + (t - 1) * 0.55)
                const radius = t < 1 ? 4.1 * Math.sin(Math.PI * t) ** 0.75 : 0
                const offset = Math.abs(distance - axis)
                if (offset > Math.max(radius, 1.4 - 0.55 * t)) continue
                const ridge = 1 - offset / Math.max(1, radius)
                pixels[i + 1] = 16 + 86 * t + 128 * ridge + 0.38 * fibre
                pixels[i + 2] = 15 + 92 * seed + 115 * t
                pixels[i + 3] = 255
            }
        }
    }
    const texture = RawTexture.CreateRGBATexture(new Uint8Array(pixels.buffer), width, height, scene,
        true, false, Texture.TRILINEAR_SAMPLINGMODE)
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE
    texture.gammaSpace = false
    return texture
}

function createGrassMesh(scene: Scene, parent: TransformNode, material: PBRCustomMaterial, variant: number, lod: number,
    roots?: Vector2[]) {
    const shape = SHAPES[variant]
    const mesh = new Mesh(`grass-${variant}-${lod}`, scene, parent)
    const positions: number[] = [], indices: number[] = [], normals: number[] = [], bladeUV: number[] = []
    const hasRidge = lod === 0
    const columns = hasRidge ? 3 : 2
    const winter = !shape.width
    const leaves = winter ? 0 : 6 - shape.stalks
    for (let blade = 0; blade < leaves; blade++) {
        // In the distance, trade one leaf segment per stalk for its crossed faces.
        const rows = lod === 2 && blade < shape.stalks ? [0] : BLADE_ROWS[lod]
        const roll = (salt: number) => FoliageManager.roll(1700 + variant, blade, salt)
        const angle = (blade + roll(1) * 0.55) * Math.PI * 2 / leaves
        const dx = Math.cos(angle), dz = Math.sin(angle)
        const root = shape.spread * (0.25 + 0.75 * roll(2))
        roots?.push(new Vector2(dx * root, dz * root))
        const height = shape.height * (0.34 + 0.30 * roll(3))
        const width = shape.width * (0.65 + 0.7 * roll(4))
        const bend = shape.bend * (0.48 + 0.52 * roll(5))
        const start = positions.length / 3
        const addVertex = (t: number, u: number, ridge: number) => {
            const along = root + bend * t ** 1.75 + ridge
            const across = (u - 0.5) * width * (0.65 + 1.5 * t) * (1 - t) + (roll(6) - 0.5) * t * 0.16
            positions.push(dx * along - dz * across, height * t * (1.32 - 0.32 * t), dz * along + dx * across)
            bladeUV.push(u, t, dx * root, dz * root)
        }
        for (const t of rows) {
            addVertex(t, 0, 0)
            if (hasRidge) addVertex(t, 0.5, width * (1 - t) * 0.16)
            addVertex(t, 1, 0)
        }
        addVertex(1, 0.5, 0)
        for (let row = 0; row < rows.length - 1; row++) {
            for (let column = 0; column < columns - 1; column++) {
                const base = start + row * columns + column
                indices.push(base, base + 1, base + columns, base + 1, base + columns + 1, base + columns)
            }
        }
        const last = start + (rows.length - 1) * columns
        for (let column = 0; column < columns - 1; column++) {
            indices.push(last + column, last + column + 1, last + columns)
        }
    }
    for (let stalk = 0; stalk < shape.stalks; stalk++) {
        const angle = variant * 2.4 + stalk * (winter ? 1.27 : 2.7)
        const dx = Math.cos(angle), dz = Math.sin(angle)
        const height = shape.height * (1 - 0.21 * stalk)
        const lean = winter ? shape.bend * (stalk === 1 ? .57 : 1) : stalk ? 0.20 : shape.bend * 0.42
        const root = winter ? shape.spread : 0.04
        const x = dx * root, z = dz * root
        roots?.push(new Vector2(x, z))
        // U in [2,3] selects the flowering stalk. V stays root-relative for motion.
        const rows = winter ? WINTER_ROWS[lod] : lod === 0 ? [0, HEAD_BASE, 1] : [0, 1]
        for (const cross of [false, true]) {
            const start = positions.length / 3
            for (const t of rows) {
                const along = lean * t * (winter ? .15 + .85 * t : .65 + .35 * t)
                const rise = winter ? t * (1.22 - .22 * t) - Math.max(0, t - HEAD_BASE) ** 2 * .7 : t
                for (const u of [0, 1]) {
                    const offset = (u - 0.5) * (winter ? .145 : stalk ? 0.10 : 0.12)
                    positions.push(x + dx * along + (cross ? dx : -dz) * offset, height * rise,
                        z + dz * along + (cross ? dz : dx) * offset)
                    bladeUV.push(2 + u, t, x, z)
                }
            }
            for (let row = 0; row < rows.length - 1; row++) {
                const base = start + 2 * row
                indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
            }
        }
    }
    VertexData.ComputeNormals(positions, indices, normals)
    const data = new VertexData()
    data.positions = positions
    data.indices = indices
    data.normals = normals
    data.applyToMesh(mesh)
    mesh.setVerticesData('grassBladeUV', bladeUV, false, 4)
    mesh.material = material
    mesh.receiveShadows = true
    mesh.isPickable = false
    mesh.setEnabled(false)
    return {mesh, triangles: indices.length / 3, matrices: [] as Matrix[], styles: [] as Vector2[]}
}

export function createGrassRenderer(scene: Scene, parent: TransformNode, contactCount = 1, interactionRadius = 0, rootShade = false) {
    const material = new PBRCustomMaterial('grassMaterial', scene)
    // All tuft batches share contact data and the same blade texture. Bind
    // them once for consecutive draws, including a fresh bind on a new pass.
    const bindGrass = material.AttachAfterBind.bind(material)
    let lastPass = -1
    material.AttachAfterBind = (mesh, effect) => {
        if (lastPass === scene.getRenderId() && scene.getCachedMaterial() === material
            && scene.getCachedEffect() === effect) return
        bindGrass(mesh, effect)
        lastPass = scene.getRenderId()
    }
    material.backFaceCulling = false
    material.twoSidedLighting = true
    material.metallic = 0
    material.roughness = 0.89
    // Match terrain attenuation for player and campfire spotlights.
    material.usePhysicalLightFalloff = false
    const bladeTexture = createBladeTexture(scene)
    material.AddUniform('grassFibres', 'sampler2D', bladeTexture)
    material.onDisposeObservable.addOnce(() => bladeTexture.dispose())
    let grainRelief = 0
    material.AddUniform('grassGrainRelief', 'float', undefined)
    material.onBindObservable.add(() => material.getEffect()?.setFloat('grassGrainRelief', grainRelief))
    const usesTimedContacts = interactionRadius > 0
    const contacts = Array.from({length: contactCount}, (_, index) => {
        const start = new Vector4(), end = new Vector4()
        material.AddUniform(`grassContactStart${index}`, 'vec4', start)
        material.AddUniform(`grassContactEnd${index}`, 'vec4', end)
        const previousStart = usesTimedContacts ? new Vector4() : undefined
        if (previousStart) material.AddUniform(`grassPreviousStart${index}`, 'vec4', previousStart)
        return {start, end, previousStart}
    })
    const interactionArea = new Vector4(0, 0, Math.max(0, interactionRadius - 1.5) ** 2, interactionRadius ** 2)
    const interactionClock = Vector2.Zero()
    if (usesTimedContacts) {
        material.AddUniform('grassInteractionArea', 'vec4', interactionArea)
        material.AddUniform('grassInteractionClock', 'vec2', interactionClock)
    }
    material.AddAttribute('grassBladeUV').AddAttribute('uvc')
    material.Vertex_Definitions(`
        attribute vec4 grassBladeUV;
        attribute vec2 uvc;
        varying vec4 vGrassStyle;
        varying float vBladeSeed;
        ${contacts.length ? `vec3 grassContact(vec3 root, vec4 start, vec4 end) {
            if (end.w <= 0.0) return vec3(0.0);
            ${usesTimedContacts ? `float age = grassInteractionClock.x - start.w;
            if (age <= 0.0 || age >= ${FOLIAGE_TRAIL_SECONDS}) return vec3(0.0);
            float attack = smoothstep(0.0, ${FOLIAGE_BEND_IN_SECONDS}, age);
            float release = 1.0 - smoothstep(${FOLIAGE_BEND_IN_SECONDS}, ${FOLIAGE_TRAIL_SECONDS}, age);
            float strength = end.w * attack * release;
            float radiusSq = 0.49;` : `float strength = end.w;
            float radiusSq = start.w * start.w;`}
            vec2 travel = end.xz - start.xz;
            float travelSq = dot(travel, travel);
            float alongTrail = travelSq > 0.00001
                ? clamp(dot(root.xz - start.xz, travel) / travelSq, 0.0, 1.0) : 1.0;
            vec3 foot = mix(start.xyz, end.xyz, alongTrail);
            vec2 away = root.xz - foot.xz;
            float distanceSq = dot(away, away);
            if (distanceSq >= radiusSq || abs(root.y - foot.y) >= 0.65) return vec3(0.0);
            float influence = (1.0 - smoothstep(0.0, radiusSq, distanceSq))
                * ${usesTimedContacts ? 'mix(0.65, 1.0, alongTrail)' : 'smoothstep(0.0, 1.0, alongTrail)'}
                * (1.0 - smoothstep(0.20, 0.65, abs(root.y - foot.y)));
            float bend = strength * influence;
            return vec3(away * inversesqrt(max(distanceSq, 0.0025)) * bend, bend);
        }` : ''}
        ${interactionRadius > 0 ? `float grassRangeWeight(vec2 root) {
            vec2 offset = root - grassInteractionArea.xy;
            return 1.0 - smoothstep(grassInteractionArea.z, grassInteractionArea.w, dot(offset, offset));
        }
        vec3 grassMovementContact(vec3 root, vec4 previousStart, vec4 start, vec4 end) {
            vec3 current = grassContact(root, start, end);
            vec3 previous = grassContact(root, previousStart, vec4(start.xyz, end.w));
            // Cross over between segments without flattening the same blade twice.
            vec3 combined = current + previous;
            return combined * (max(current.z, previous.z) / max(0.0001, combined.z));
        }` : ''}
    `)
    material.Vertex_MainBegin(`
        vGrassStyle = vec4(grassBladeUV.xy, uvc);
        vBladeSeed = fract(dot(grassBladeUV.zw, vec2(7.7, 13.1)) + uvc.y);
    `)
    if (contacts.length) material.Vertex_After_WorldPosComputed(`
        if (grassBladeUV.y > 0.0${usesTimedContacts ? ' && grassInteractionClock.x < grassInteractionClock.y' : ''}) {
            vec3 rootW = (finalWorld * vec4(grassBladeUV.z, 0.0, grassBladeUV.w, 1.0)).xyz;
            float rangeWeight = ${interactionRadius > 0 ? 'grassRangeWeight(rootW.xz)' : '1.0'};
            if (rangeWeight > 0.0) {
                vec3 displacement = vec3(0.0);
                ${contacts.map((_, index) => usesTimedContacts
                    ? `displacement += grassMovementContact(rootW, grassPreviousStart${index}, grassContactStart${index}, grassContactEnd${index});`
                    : `displacement += grassContact(rootW, grassContactStart${index}, grassContactEnd${index});`).join('\n                ')}
                float h = grassBladeUV.y;
                displacement *= rangeWeight * h * h * min(1.0, ${GRASS_MAX_BEND} / max(displacement.z, 0.0001));
                worldPos.xz += displacement.xy;
                worldPos.y -= min(worldPos.y - rootW.y, displacement.z * 0.28);
                vPositionW = worldPos.xyz;
                #ifdef NORMAL
                    vNormalW = normalize(vec3(vNormalW.x,
                        vNormalW.y - dot(vNormalW.xz, displacement.xy) * 2.0, vNormalW.z));
                #endif
            }
        }
    `)
    material.Fragment_Definitions(`
        varying vec4 vGrassStyle;
        varying float vBladeSeed;
    `)
    material.Fragment_Before_Lights(`
        float bladeHeight = vGrassStyle.y;
        float tone = vGrassStyle.z;
        vec3 root = vec3(0.045, 0.082, 0.019);
        vec3 tip = vec3(0.19, 0.30, 0.073);
        if (tone > 0.5) {
            root = vec3(0.070, 0.082, 0.029);
            tip = vec3(0.32, 0.37, 0.13);
        }
        if (tone > 1.5) {
            root = vec3(0.095, 0.064, 0.022);
            tip = vec3(0.43, 0.35, 0.135);
        }
        if (tone > 2.5) {
            root = vec3(0.055, 0.038, 0.023);
            tip = vec3(0.31, 0.235, 0.145);
        }
        bool stalk = vGrassStyle.x > 1.5;
        bool head = stalk && bladeHeight >= ${HEAD_BASE};
        float u = stalk ? vGrassStyle.x - 2.0 : vGrassStyle.x;
        if (vBladeSeed < 0.5) u = 1.0 - u;
        float v = bladeHeight * 0.68 + vBladeSeed * 0.32;
        if (stalk) v = head ? (bladeHeight - ${HEAD_BASE}) / (1.0 - ${HEAD_BASE}) : ${HEAD_BASE} - bladeHeight;
        vec4 fibres = texture2D(grassFibres, vec2(u, v));
        // Keep subpixel stems connected to their heads at game zoom.
        float stemRadius = max(0.115 - 0.05 * bladeHeight, min(0.23, 0.57 * fwidth(u)));
        float grain = (head ? fibres.g : fibres.r) - 0.5;
        float dry = smoothstep(0.49, 0.97, bladeHeight + 0.48 * (vBladeSeed - 0.5) + 0.31 * grain);
        vec3 blade = mix(root, tip, smoothstep(0.06, 0.78, bladeHeight));
        if (tone < 2.5) blade = mix(blade, vec3(0.44, 0.29, 0.115), dry * (tone > 1.5 ? 0.85 : 0.53));
        if (head) {
            vec3 husk = tone < 0.5 ? vec3(0.085, 0.13, 0.029) : vec3(0.16, 0.085, 0.035);
            vec3 straw = tone < 0.5 ? vec3(0.54, 0.49, 0.17) : vec3(0.65, 0.49, 0.21);
            if (tone > 2.5) straw = vec3(0.46, 0.36, 0.235);
            blade = mix(husk, straw, clamp(fibres.b + 0.34 * vBladeSeed + 0.25 * v - 0.28, 0.0, 1.0));
        }
        surfaceAlbedo *= blade * (0.64 + vGrassStyle.w * 0.28 + vBladeSeed * 0.44 + grain * 1.24);
        float snowCover = 0.0;
        if (tone > 3.5 && bladeHeight < 0.30) {
            // Use blade-local coordinates so the coating bends with the blade.
            float rim = 0.045 + 0.04 * vBladeSeed + 0.04 * grain;
            snowCover = (1.0 - smoothstep(rim - 0.055, rim + 0.035, bladeHeight)) * 0.88;
            vec3 snow = vec3(0.66, 0.72, 0.80) * (0.96 + 0.12 * grain);
            surfaceAlbedo = mix(surfaceAlbedo, snow, snowCover);
        }

        // Soften the lighting seam where the two faces of a stalk cross.
        vec3 bladeNormal = normalW + vec3(0.0, stalk ? 2.2 : 0.45, 0.0);
        if (grassGrainRelief > 0.5) {
            // Turn the local grain into shallow relief using the deformed blade surface.
            vec2 grainGradient = vec2(dFdx(grain), dFdy(grain));
            vec3 bladeDx = dFdx(vPositionW), bladeDy = dFdy(vPositionW);
            vec3 acrossX = cross(bladeDy, geometricNormalW), acrossY = cross(geometricNormalW, bladeDx);
            float bladeDet = dot(bladeDx, acrossX);
            vec3 grainSlope = 0.0018 * sign(bladeDet) * (grainGradient.x * acrossX + grainGradient.y * acrossY)
                / max(abs(bladeDet), 1e-8);
            bladeNormal -= (1.0 - snowCover) * grainSlope / max(1.0, length(grainSlope) * 5.0);
        }
        if (stalk && (head ? fibres.a < 0.38 : abs(u - 0.5) > stemRadius)) discard;
        normalW = normalize(bladeNormal);
    `)

    const roots = rootShade ? SHAPES.map(() => [] as Vector2[]) : undefined
    const batches = SHAPES.map((_, variant) => BLADE_ROWS.map((_, lod) =>
        createGrassMesh(scene, parent, material, variant, lod, lod === 0 ? roots?.[variant] : undefined)))
    const allBatches = batches.flat()
    const shade = roots ? createGrassContactShade(scene, parent, roots, GRASS_ROOT_INSET + 0.006) : undefined
    let footprintRadius = shade ? Math.SQRT1_2 : 0
    let bladeHeight = 0
    for (const {mesh} of allBatches) {
        const {minimum, maximum} = mesh.getBoundingInfo().boundingBox
        footprintRadius = Math.max(footprintRadius, Math.hypot(
            Math.max(-minimum.x, maximum.x), Math.max(-minimum.z, maximum.z),
        ))
        bladeHeight = Math.max(bladeHeight, maximum.y)
    }
    const shadeMatrices: Matrix[] = [], shadeStyles: Vector2[] = []
    const shadeStylesByVariant = shade ? SHAPES.map((_, variant) => [new Vector2(variant, 0.155), new Vector2(variant, 0.19)]) : undefined
    type Candidate = {
        matrix: Matrix, style: Vector2, snowStyle?: Vector2, shadeStyle?: Vector2,
        forced: number, variant: number, rank: number, distance: number, priority: number, lod: number
    }
    const candidateByTuft = new WeakMap<GrassTuft, Candidate>()
    const parentToView = Matrix.Identity()
    const eligible: Candidate[] = []
    let candidates: Candidate[] = []
    return {
        meshes: allBatches.map(batch => batch.mesh),
        interactionRadius,
        footprintRadius,
        bladeHeight,
        setInteractionCenter(center: Vector3) {
            interactionArea.x = center.x
            interactionArea.y = center.z
        },
        setInteractionClock(seconds: number, expiresAt?: number) {
            interactionClock.x = seconds
            if (expiresAt !== undefined) interactionClock.y = expiresAt
        },
        setMovementContact(index: number, start: Vector3, end: Vector3, sampledAt: number,
            previousStart: Vector3, previousSampledAt?: number) {
            contacts[index].start.set(start.x, start.y, start.z, sampledAt)
            contacts[index].end.set(end.x, end.y, end.z, 0.3)
            contacts[index].previousStart!.set(previousStart.x, previousStart.y, previousStart.z, previousSampledAt ?? -1)
        },
        setInteraction(index: number, start: Vector3, end: Vector3, radius: number, strength: number) {
            contacts[index].start.set(start.x, start.y, start.z, radius)
            contacts[index].end.set(end.x, end.y, end.z, strength)
        },
        clearInteractions(from = 0) {
            for (let index = from; index < contacts.length; index++) contacts[index].end.w = 0
        },
        dispose() {
            shade?.dispose()
            material.dispose()
        },
        setTufts(tufts: GrassTuft[]) {
            candidates = tufts.map(tuft => {
                const cached = candidateByTuft.get(tuft)
                if (cached) return cached
                const {matrix, tone, snowed, forced} = tuft
                const x = Math.round(matrix.m[12] * 1024), z = Math.round(matrix.m[14] * 1024)
                const seed = FoliageManager.hashTile(x, z, 12201)
                const variant = snowed ? FIRST_SNOW_SHAPE + seed % (SHAPES.length - FIRST_SNOW_SHAPE) : seed % FIRST_SNOW_SHAPE
                const colorVariation = FoliageManager.roll(x, z, 12200)
                const candidate = {
                    matrix, style: new Vector2(snowed ? 3 : tone, colorVariation),
                    snowStyle: snowed ? new Vector2(4, colorVariation) : undefined,
                    shadeStyle: shadeStylesByVariant?.[variant][snowed ? 1 : 0],
                    variant, forced: Number(forced === true),
                    rank: FoliageManager.roll(x, z, 12202), distance: 0, priority: 0, lod: 0,
                }
                candidateByTuft.set(tuft, candidate)
                return candidate
            })
        },
        render(centerX: number, centerZ: number, detail: GrassDetail, density: number, camera?: Camera | null) {
            grainRelief = detail === 'low' ? 0 : 1
            for (const batch of allBatches) batch.matrices.length = batch.styles.length = 0
            shadeMatrices.length = shadeStyles.length = 0
            eligible.length = 0
            const budget = BUDGETS[detail]
            const minimumLod = DISTANCE_DETAIL[detail]
            const showShade = !!shade && detail !== 'low'
            const shadeTriangles = showShade ? GRASS_CONTACT_TRIANGLES : 0
            if (camera) parent.computeWorldMatrix().multiplyToRef(camera.getViewMatrix(), parentToView)
            const view = parentToView.m
            const depthSign = scene.useRightHandedSystem ? -1 : 1
            let requestedTriangles = 0
            for (const tuft of candidates) {
                if (tuft.rank >= density) continue
                const m = tuft.matrix.m
                const dx = m[12] - centerX, dz = m[14] - centerZ
                tuft.distance = dx * dx + dz * dz
                // Perspective size follows depth along the view axis, including height above the player.
                const depth = camera ? depthSign * (m[12] * view[2] + m[13] * view[6] + m[14] * view[10] + view[14]) : tuft.distance
                if (depth < 0) continue
                tuft.priority = depth
                // Sparse winter stems share one draw per shape across the view.
                tuft.lod = tuft.snowStyle ? minimumLod : Math.max(minimumLod, tuft.distance < 25 ? 0 : tuft.distance < 100 ? 1 : 2)
                requestedTriangles += batches[tuft.variant][tuft.lod].triangles + shadeTriangles
                eligible.push(tuft)
            }
            if (requestedTriangles > budget) {
                eligible.sort((a, b) => b.forced - a.forced || a.priority - b.priority || a.distance - b.distance || a.rank - b.rank)
            }
            let triangles = 0, count = 0
            for (const tuft of eligible) {
                const variants = batches[tuft.variant]
                const available = budget - triangles - shadeTriangles
                const batch = variants[tuft.lod].triangles <= available ? variants[tuft.lod] : variants[2]
                if (batch.triangles > available) break
                batch.matrices.push(tuft.matrix)
                batch.styles.push(detail === 'high' && tuft.snowStyle ? tuft.snowStyle : tuft.style)
                if (showShade && tuft.shadeStyle) {
                    shadeMatrices.push(tuft.matrix)
                    shadeStyles.push(tuft.shadeStyle)
                }
                triangles += batch.triangles + shadeTriangles
                count++
            }
            for (const batch of allBatches) {
                updateWorldInstanceBuffers(batch.mesh, batch.matrices, batch.styles)
                batch.mesh.setEnabled(batch.matrices.length > 0)
            }
            shade?.render(shadeMatrices, shadeStyles)
            return {triangles, count, budget}
        },
    }
}
