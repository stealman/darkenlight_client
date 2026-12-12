import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration.js'
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex.js'
import { Color3, Matrix, Mesh, Quaternion, Scene, ShaderMaterial, StandardMaterial, Texture, Vector3, VertexData } from '@babylonjs/core'
import { GOLD_DROP_DURATION_MS } from '@game/game/mechanics/constants'

// Offsets in the finished pile. The falling coins land in these same poses.
const coins = [
    {x: -.140, y: .007, z: -.046, yaw: .7, tilt: .05},
    {x: -.094, y: .008, z: -.114, yaw: 2.1, tilt: -.055},
    {x: .021, y: .007, z: -.110, yaw: 1.4, tilt: -.04},
    {x: .099, y: .009, z: -.073, yaw: 2.9, tilt: .11},
    {x: .147, y: .007, z: .048, yaw: 4.1, tilt: .06},
    {x: .074, y: .007, z: .103, yaw: .8, tilt: .06},
    {x: -.043, y: .008, z: .122, yaw: 5.3, tilt: -.06},
    {x: -.120, y: .008, z: .047, yaw: 3.5, tilt: -.08},
    {x: -.035, y: .012, z: .005, yaw: 1.8, tilt: .12},
    {x: .046, y: .014, z: .005, yaw: 4.5, tilt: -.13},
    {x: -.060, y: .019, z: -.047, yaw: 5.9, tilt: -.15},
    {x: .021, y: .021, z: -.041, yaw: 2.7, tilt: .15},
    {x: .048, y: .022, z: .042, yaw: 3.2, tilt: .16},
    {x: -.020, y: .031, z: .030, yaw: 2.2, tilt: -.27},
]

export const GOLD_COINS_PER_DROP = coins.length
export const GOLD_GLINT_START_ATTRIBUTE = 'goldGlintStart'
const COIN_SCALE = 1.25
const coinScale = new Vector3(COIN_SCALE, COIN_SCALE, COIN_SCALE)
const FLIGHT_TIMELINE_MS = 980
const FLIGHT_PEAK_SCALE = 1.2

function createCoinVertices() {
    const segments = 32
    const profile = [
        {radius: 0, y: -.0034, uvr: 0, shade: .90},
        {radius: .0430, y: -.0034, uvr: .427, shade: .91},
        {radius: .0470, y: -.0020, uvr: .474, shade: .80},
        {radius: .0470, y: .0020, uvr: .481, shade: .84},
        {radius: .0448, y: .0038, uvr: .448, shade: 1},
        {radius: .0417, y: .0037, uvr: .417, shade: .98},
        {radius: .0385, y: .0025, uvr: .385, shade: .90},
        {radius: 0, y: .0025, uvr: 0, shade: .98},
    ]
    const positions: number[] = [], indices: number[] = [], colors: number[] = [], uvs: number[] = []
    for (let ring = 0; ring < profile.length; ring++) {
        const {radius, y, uvr, shade} = profile[ring]
        for (let segment = 0; segment < segments; segment++) {
            const angle = segment * 2 * Math.PI / segments
            const r = radius * (1 + .014 * Math.cos(angle * 5) + .008 * Math.cos(angle * 11))
            positions.push(r * Math.cos(angle), y, r * Math.sin(angle))
            uvs.push(.5 + uvr * Math.cos(angle), .5 + uvr * Math.sin(angle))
            colors.push(shade, shade, shade, 1)

            if (ring === 0) continue
            const next = (segment + 1) % segments
            const previousRing = (ring - 1) * segments
            const currentRing = ring * segments
            if (ring > 1) indices.push(previousRing + segment, previousRing + next, currentRing + segment)
            if (ring < profile.length - 1) indices.push(previousRing + next, currentRing + next, currentRing + segment)
        }
    }

    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    const vertices = new VertexData()
    vertices.positions = positions
    vertices.indices = indices
    vertices.normals = normals
    vertices.colors = colors
    vertices.uvs = uvs
    return vertices
}

function createGoldContactShadow(scene: Scene) {
    const material = new StandardMaterial('gold-contact-shadow', scene)
    material.disableLighting = true
    material.disableDepthWrite = true
    material.emissiveColor = new Color3(.025, .019, .014)

    const positions: number[] = [], colors: number[] = [], indices: number[] = []
    const segments = 20
    const rings = [{radius: 0, opacity: .25}, {radius: .44, opacity: .20},
        {radius: .75, opacity: .07}, {radius: 1, opacity: 0}]
    for (let ring = 0; ring < rings.length; ring++) {
        const {radius, opacity} = rings[ring]
        for (let segment = 0; segment < segments; segment++) {
            const angle = 2 * Math.PI * segment / segments
            positions.push(.23 * COIN_SCALE * radius * Math.cos(angle), -.003, .21 * COIN_SCALE * radius * Math.sin(angle))
            colors.push(1, 1, 1, opacity)
            if (ring === 0) continue
            const next = (segment + 1) % segments
            const inner = (ring - 1) * segments, outer = ring * segments
            if (ring > 1) indices.push(inner + segment, outer + segment, inner + next)
            indices.push(inner + next, outer + segment, outer + next)
        }
    }

    const shadow = new Mesh('gold-pile-contact-shadow', scene)
    const vertices = new VertexData()
    vertices.positions = positions
    vertices.colors = colors
    vertices.indices = indices
    vertices.applyToMesh(shadow)
    shadow.material = material
    shadow.hasVertexAlpha = true
    shadow.isPickable = false
    shadow.setEnabled(false)
    return shadow
}

function createGoldMaterial(scene: Scene, name: string, surface: Texture, relief: Texture) {
    const material = new StandardMaterial(name, scene)
    material.diffuseTexture = surface
    material.bumpTexture = relief
    material.emissiveColor.set(.42, .31, .16)
    material.specularColor.set(.68, .49, .24)
    material.specularPower = 42
    return material
}

function createGoldPileGlint(scene: Scene) {
    const material = new ShaderMaterial('gold-pile-glint', scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute float ${GOLD_GLINT_START_ATTRIBUTE};
            uniform mat4 viewProjection;
            uniform vec2 inverseViewport;
            uniform float time;
            uniform vec3 coinGlintAnchors[${GOLD_COINS_PER_DROP}];
            #include<instancesDeclaration>
            varying vec2 glintPosition;
            varying float glintStrength;

            float glintRandom(vec2 key) {
                return fract(sin(dot(key, vec2(12.9898, 78.233))) * 43758.5453);
            }

            float glintEventTime(float eventIndex, float seed) {
                // Offset each event within its slot so its neighbors stay in order.
                return eventIndex + min(eventIndex, 1.0) * 0.32 * glintRandom(vec2(eventIndex, seed + 17.0));
            }

            void main() {
                #include<instancesVertex>
                float seed = 127.0 * glintRandom(finalWorld[3].xz + finalWorld[0].xz);
                float period = mix(0.36, 0.55, glintRandom(vec2(seed, 5.0)));
                float clock = max(0.0, time - ${GOLD_GLINT_START_ATTRIBUTE});
                float timeline = clock / period;
                float currentEvent = floor(timeline);
                float start = glintEventTime(currentEvent, seed);
                if (timeline < start) {
                    currentEvent -= 1.0;
                    start = glintEventTime(currentEvent, seed);
                }
                float next = glintEventTime(currentEvent + 1.0, seed);
                float blend = smoothstep(0.18, 0.96, (timeline - start) / (next - start));
                float eventIndex = currentEvent + position.z;

                // Interleave the candidate coins so consecutive events land on different coins.
                float parity = mod(eventIndex, 2.0);
                float choices = ceil((${GOLD_COINS_PER_DROP.toFixed(1)} - parity) * 0.5);
                int coinIndex = int(2.0 * floor(glintRandom(vec2(eventIndex, seed)) * choices) + parity);
                float peak = mix(0.88, 1.0, glintRandom(vec2(eventIndex, seed + 41.0)));
                glintStrength = peak * sqrt(mix(1.0 - blend, blend, position.z));
                glintPosition = position.xy;

                gl_Position = viewProjection * finalWorld * vec4(coinGlintAnchors[coinIndex], 1.0);
                // Keep the reflection legible at the normal game zoom while its anchor stays in world space.
                gl_Position.xy += position.xy * inverseViewport * gl_Position.w * mix(10.0, 17.0, glintStrength);
            }
        `,
        fragmentSource: `
            precision highp float;
            varying vec2 glintPosition;
            varying float glintStrength;

            void main() {
                vec2 p = abs(mat2(0.981, 0.195, -0.195, 0.981) * glintPosition);
                float radius = length(p);
                float core = 1.0 - smoothstep(0.10, 0.28, radius);
                float horizontal = (1.0 - smoothstep(0.07, 0.9, p.x))
                    * (1.0 - smoothstep(0.015, max(0.05, 0.135 - 0.12 * p.x), p.y));
                float vertical = (1.0 - smoothstep(0.05, 0.72, p.y))
                    * (1.0 - smoothstep(0.015, max(0.05, 0.125 - 0.12 * p.y), p.x));
                float glint = max(core, max(horizontal, vertical) * 0.85);
                float halo = (1.0 - smoothstep(0.1, 0.55, radius)) * 0.27;
                vec3 tint = mix(vec3(1.0, 0.69, 0.30), vec3(1.0, 0.99, 0.91), max(core, glint));
                gl_FragColor = vec4(tint, max(glint, halo) * glintStrength);
            }
        `,
    }, {
        attributes: ['position', GOLD_GLINT_START_ATTRIBUTE],
        uniforms: ['world', 'viewProjection', 'inverseViewport', 'time', 'coinGlintAnchors'],
        needAlphaBlending: true,
    })
    material.setArray3('coinGlintAnchors', coins.flatMap(({x, y, z}) => {
        const azimuth = Math.atan2(z, x)
        return [
            (x + .031 * Math.cos(azimuth)) * COIN_SCALE,
            (y + .027) * COIN_SCALE,
            (z + .031 * Math.sin(azimuth)) * COIN_SCALE,
        ]
    }))
    material.backFaceCulling = false
    material.disableDepthWrite = true
    const engine = scene.getEngine()
    material.onBindObservable.add(() => {
        const effect = material.getEffect()
        effect?.setFloat('time', performance.now() * .001)
        effect?.setFloat2('inverseViewport', 1 / engine.getRenderWidth(), 1 / engine.getRenderHeight())
    })

    const glint = new Mesh('gold-pile-glint', scene)
    const vertices = new VertexData()
    // The local z coordinate selects the current or incoming reflection.
    vertices.positions = [
        -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0,
        -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1,
    ]
    vertices.indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]
    vertices.applyToMesh(glint)
    glint.material = material
    glint.isPickable = false
    glint.alwaysSelectAsActiveMesh = true
    glint.doNotSyncBoundingInfo = true
    glint.setEnabled(false)
    return glint
}

export function createGoldDropMeshes(scene: Scene) {
    const surface = new Texture('./images/gfx/coin-gold-albedo.png', scene)
    const relief = new Texture('./images/gfx/coin-gold-normal.png', scene)
    relief.gammaSpace = false
    relief.level = .55
    const coin = new Mesh('gold-drop-coin', scene)
    coin.material = createGoldMaterial(scene, 'gold-in-flight', surface.clone(), relief.clone())
    const vertices = createCoinVertices()
    vertices.applyToMesh(coin)
    const rotation = Quaternion.Identity()
    const transform = new Matrix()
    const pileVertices = coins.map(pose => {
        Quaternion.RotationYawPitchRollToRef(pose.yaw, pose.tilt, 0, rotation)
        const position = new Vector3(pose.x * COIN_SCALE, pose.y * COIN_SCALE, pose.z * COIN_SCALE)
        Matrix.ComposeToRef(coinScale, rotation, position, transform)
        return vertices.clone().transform(transform)
    })
    const pile = new Mesh('gold-drop-pile', scene)
    pileVertices[0].merge(pileVertices.slice(1)).applyToMesh(pile)
    pile.material = createGoldMaterial(scene, 'gold-loot', surface, relief)
    for (const mesh of [coin, pile]) {
        mesh.isPickable = false
        mesh.setEnabled(false)
    }
    return {coin, pile, shadow: createGoldContactShadow(scene), glint: createGoldPileGlint(scene)}
}

export class GoldDropAnimation {
    startTime?: number
    private readonly position = new Vector3()
    private readonly rotation = Quaternion.Identity()
    private readonly towardCamera = new Vector3(-1, 0, -1).normalize()

    constructor(readonly source: {x: number, y: number, z: number}, cameraPosition?: Vector3) {
        if (!cameraPosition) return
        const dx = cameraPosition.x - source.x
        const dz = cameraPosition.z - source.z
        const horizontalDistance = Math.hypot(dx, dz)
        if (horizontalDistance > 0.01) {
            this.towardCamera.set(dx / horizontalDistance, 0, dz / horizontalDistance)
        }
    }

    writeCoins(target: Vector3, surfaceY: number, yaw: number, time: number, matrix: Matrix,
        buffer: Float32Array, offset: number) {
        const sin = Math.sin(yaw)
        const cos = Math.cos(yaw)
        const age = Math.max(0, time - (this.startTime ?? time)) * FLIGHT_TIMELINE_MS / GOLD_DROP_DURATION_MS
        for (let index = 0; index < coins.length; index++) {
            const pose = coins[index]
            const delay = (index * 23) % 106
            // Stagger the release so the coins tumble out over a few frames.
            if (age < delay) continue
            const flight = 550 + (index * 47) % 161
            const air = Math.min(1, (age - delay) / flight)
            const settle = Math.min(1, Math.max(0, age - delay - flight) / 155)
            const remaining = 1 - air
            // Start at the near side of the mob, then steer from the viewer toward the safe landing point.
            const travel = air * air * (3 - 2 * air)
            const lead = remaining ** 3 * .34 + 3 * remaining * remaining * air * 1.10
            const fan = Math.sin(index * 2.4) * .25 * 4 * air * remaining
            const spread = .17 * (travel - settle)
            const landingX = target.x + (pose.x * cos + pose.z * sin) * COIN_SCALE
            const landingZ = target.z + (-pose.x * sin + pose.z * cos) * COIN_SCALE
            const landingY = surfaceY + pose.y * COIN_SCALE
            const launchY = this.source.y + .65 + .06 * Math.sin(index * 2.4)
            const baseMidpointY = Math.max(launchY, landingY) + .52 + .18 * Math.sin(index * 1.7) ** 2
            const baseControlY = 2 * baseMidpointY - .5 * (launchY + landingY)
            const rise = baseControlY - launchY
            const basePeakY = launchY + rise ** 2 / (2 * rise + launchY - landingY)
            const peakY = this.source.y + (basePeakY - this.source.y) * FLIGHT_PEAK_SCALE
            // This control point gives the desired peak even when the two endpoints differ in height.
            const controlY = peakY + Math.sqrt((peakY - launchY) * (peakY - landingY))
            const flightY = remaining ** 2 * launchY + 2 * remaining * air * controlY + air ** 2 * landingY
            const bounce = .052 * 4 * settle * (1 - settle)
            this.position.set(
                this.source.x + this.towardCamera.x * lead + this.towardCamera.z * fan
                    + (landingX - this.source.x) * travel + (landingX - target.x) * spread,
                flightY + bounce,
                this.source.z + this.towardCamera.z * lead - this.towardCamera.x * fan
                    + (landingZ - this.source.z) * travel + (landingZ - target.z) * spread
            )
            const direction = index % 2 === 0 ? 1 : -1
            const turn = direction * remaining * (6.2 + .75 * (index % 4))
            Quaternion.RotationYawPitchRollToRef(yaw + pose.yaw + .48 * turn,
                pose.tilt + turn + direction * (1 - settle) * air * .30, .32 * turn, this.rotation)
            Matrix.ComposeToRef(coinScale, this.rotation, this.position, matrix)
            matrix.copyToArray(buffer, offset * 16)
            offset++
        }
        return offset
    }
}
