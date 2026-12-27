import {Mesh, ShaderMaterial, Vector3, VertexData, type Scene, type TransformNode} from '@babylonjs/core'
import type {CharacterEffect, EffectTarget} from './characterEffect'
import type {GroundHeight} from './lightningGroundSparks'
import {createElementalLayer} from './elementalWeaponParticles'

// One thin instance per world-space ice patch. Steps and broken crowns fade in
// just over a second. Only the current standing crown has an open-ended lifetime.
const CAPACITY = 10
const STANDING = 1e6

function createIce(scene: Scene) {
    const mesh = new Mesh('frostbite', scene)
    mesh.isPickable = false
    mesh.alwaysSelectAsActiveMesh = true
    mesh.doNotSyncBoundingInfo = true
    const positions: number[] = []
    const indices: number[] = []
    const uvs: number[] = []
    const directions: number[] = []
    const vertex = (x: number, y: number, z: number, light: number, height: number, dx = 0, dz = 0) => {
        positions.push(x, y, z)
        uvs.push(light, height)
        directions.push(dx, dz)
        return positions.length / 3 - 1
    }
    for (const z of [-.56, .56]) {
        for (const x of [-.56, .56]) vertex(x, .025, z, -1, 0)
    }
    indices.push(0, 1, 2, 1, 3, 2)

    // Leave gaps between the uneven fans so the stride stays visible.
    for (const [angle, radius, height, width, lean] of [
        [0, .28, .46, .085, .11], [.4, .26, .24, .08, .16], [.84, .26, .32, .073, .08],
        [1.52, .31, .18, .092, .15], [2.28, .28, .42, .088, .09], [2.8, .26, .24, .075, .18],
        [3.15, .29, .52, .085, .08], [3.56, .3, .31, .085, .13], [3.97, .27, .16, .08, .14],
        [4.67, .3, .21, .075, .09], [5.47, .28, .33, .09, .12], [5.95, .25, .19, .065, .17],
    ]) {
        const x = Math.cos(angle), z = Math.sin(angle)
        const point = (side: number, h: number, light: number) => {
            const a = angle + side * Math.PI * .4
            const w = width * (h === 0 ? 1 : .77)
            const r = radius + lean * h
            return vertex(x * r + Math.cos(a) * w, height * h, z * r + Math.sin(a) * w, light, h, x, z)
        }
        for (let side = 0; side < 5; side++) {
            const light = .44 + .34 * Math.sin(angle * 7 + side * 2.5)
            const a = point(side, 0, light), b = point(side + 1, 0, light)
            const c = point(side, .68, light), d = point(side + 1, .68, light)
            const tip = vertex(x * (radius + lean), height, z * (radius + lean), light, 1, x, z)
            indices.push(a, b, c, b, d, c, c, d, tip)
        }
    }
    // UV.x selects the ground (-1), mist (-2), ice dust (-3) or a prism face
    // (its brightness). Quads for mist and dust are camera-aligned in the shader.
    for (let i = 0; i < 32; i++) {
        const start = positions.length / 3
        for (const y of [-1, 1]) {
            for (const x of [-1, 1]) vertex(x, y, 0, i < 6 ? -2 : -3, i)
        }
        indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2)
    }
    const data = new VertexData()
    data.positions = positions
    data.indices = indices
    data.uvs = uvs
    data.uvs2 = directions
    data.applyToMesh(mesh)
    const material = new ShaderMaterial('frostbiteIce', scene, {
        vertexSource: `
            precision highp float;
            attribute vec3 position;
            attribute vec2 uv;
            attribute vec2 uv2;
            attribute vec4 freeze;
            #include<instancesDeclaration>
            uniform mat4 viewProjection;
            uniform mat4 view;
            uniform float time;
            varying vec2 face;
            varying vec2 coord;
            varying vec4 state;

            float rand(float x) { return fract(sin(x) * 4375.23); }
            void main() {
                #include<instancesVertex>
                float age = time - freeze.x;
                float broken = max(0., time - freeze.y);
                float crown = freeze.z;
                float seed = freeze.w;
                float fade = 1. - smoothstep(.18, 1.08, broken);
                if (fade <= 0.) {
                    gl_Position = vec4(2., 2., 2., 1.);
                    return;
                }
                face = uv;
                coord = position.xz;
                vec3 p = position;
                float size = mix(.62, 1., crown);
                float opacity = fade;
                vec2 billboard = vec2(0.);
                if (uv.x < -1.5) {
                    bool fog = uv.x > -2.5;
                    float a = seed + uv.y * 2.4;
                    vec2 dir = vec2(cos(a), sin(a));
                    float r = rand(a);
                    float life = (fog ? 1.1 : .82) * (.72 + .52 * r);
                    float t = age / life - .24 * rand(a + 5.);
                    // Flurries cycle while standing. A footfall only emits one puff.
                    if (crown > .5) t = fract(t + rand(a + 3.));
                    float envelope = smoothstep(0., .14, t) * (1. - smoothstep(.28, 1., t));
                    opacity *= envelope * smoothstep(0., .13, age);
                    coord = position.xy;
                    p.xz = dir * (.105 + (.26 + .39 * r) * t) * size;
                    p.y = .065 + t * (fog ? .31 : .45 + .46 * rand(a + 5.));
                    if (fog) {
                        billboard = coord * vec2(.37, .22) * (.74 + t) * (.4 + .6 * size);
                        p.xz += .07 * vec2(sin(a + t * 5.), cos(a - t * 4.));
                    } else {
                        p.xz += vec2(-dir.y, dir.x) * .09 * sin(6. * t + a);
                        float flash = pow(.5 + .5 * sin(a + 11. * t), 6.);
                        billboard = coord * (.018 + r * .022 + .031 * flash);
                        opacity *= .56 + .44 * flash;
                    }
                } else if (uv.x < 0.) {
                    p.xz *= size;
                } else {
                    // Grow at staggered times. On release the facets separate, tumble
                    // and fall back under gravity, leaving the frozen ground behind.
                    vec2 normal = uv2;
                    float r = rand(dot(normal, vec2(16.7, 74.)) + seed);
                    float grow = smoothstep(.0, mix(.09, .26 + .18 * r, crown), min(age, freeze.y - freeze.x));
                    float flight = max(0., broken - .052 * r);
                    float spread = flight * (.42 + rand(uv.x * 32.) * 1.24);
                    float melt = smoothstep(.0, .28 + .2 * r, flight);
                    p.y *= grow * mix(.15 + .22 * r, 1., crown);
                    p.xz *= size;
                    vec3 pivot = vec3(normal.x * .31 * size, .12 * grow * size, normal.y * .31 * size);
                    vec3 offset = (p - pivot) * (1. - melt);
                    float angle = flight * (6. + 11. * r);
                    vec2 radial = vec2(dot(offset.xz, normal), offset.y);
                    vec2 spin = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * radial;
                    offset.xz += normal * (spin.x - radial.x);
                    offset.y = spin.y;
                    p = pivot + offset;
                    p.xz += normal * spread * size;
                    p.y += flight * (1.05 + 1.7 * r - 6. * flight) * size;
                    opacity *= (1. - melt) * grow * smoothstep(-.075, .015, p.y);
                }
                state = vec4(age, broken, opacity, seed);
                vec4 worldPos = finalWorld * vec4(p, 1.);
                worldPos.xyz += vec3(view[0].x,view[1].x,view[2].x) * billboard.x
                              + vec3(view[0].y,view[1].y,view[2].y) * billboard.y;
                gl_Position = viewProjection * worldPos;
            }`,
        fragmentSource: `
            precision highp float;
            varying vec2 face;
            varying vec2 coord;
            varying vec4 state;

            float noise(vec2 p) {
                vec2 i = floor(p);
                vec2 f = smoothstep(vec2(0.), vec2(1.), fract(p));
                float a = dot(i, vec2(1., 57.));
                vec4 v = fract(sin(a + vec4(0.,1.,57.,58.)) * 4375.23);
                return mix(mix(v.x,v.y,f.x), mix(v.z,v.w,f.x), f.y);
            }
            // Distance between the two closest ice grains gives thin, irregular seams.
            float seams(vec2 p) {
                vec2 nearest = vec2(5.);
                for (int i = -1; i <= 1; i++) {
                    for (int j = -1; j <= 1; j++) {
                        vec2 cell = vec2(float(i), float(j));
                        vec2 seed = floor(p) + cell;
                        vec2 offset = .5 + .37 * sin(mat2(35.1, 13.2, 25.7, 42.3) * seed);
                        vec2 delta = cell + offset - fract(p);
                        float d = dot(delta, delta);
                        nearest.y = min(nearest.y, max(d, nearest.x));
                        nearest.x = min(nearest.x, d);
                    }
                }
                return 1. - smoothstep(.0, .11, nearest.y - nearest.x);
            }
            void main() {
                float age = state.x;
                float crack = exp(-12. * abs(state.y - .065)) * smoothstep(.0, .04, state.y);
                float alpha = state.z;
                float seed = state.w;
                if (alpha <= .001) discard;
                vec3 tint;
                if (face.x < -2.5) {
                    vec2 d = abs(coord);
                    float star = max(0., 1. - 2. * d.x * d.y - .68 * (d.x + d.y));
                    alpha *= star * star * (1. - smoothstep(.55, 1., length(d)));
                    tint = vec3(.75, .96, 1.);
                } else if (face.x < -1.5) {
                    vec2 q = coord * 1.8 + vec2(seed, face.y - age * 1.8);
                    float wisps = noise(q + noise(q * 2.5));
                    alpha *= (.32 + .16 * crack) * wisps * (1. - smoothstep(.08, 1., length(coord)));
                    tint = vec3(.42, .78, 1.);
                } else if (face.x < 0.) {
                    vec2 q = coord * 6. + seed;
                    float grain = noise(q * 3.);
                    float d = length(coord) + .17 * (noise(q) - .5) + .075 * (grain - .5);
                    float front = .52 * smoothstep(0., .22, age);
                    float veins = seams(q + .21 * grain);
                    float needles = pow(.5 + .5 * cos(atan(coord.y, coord.x + .00001) * 17. + grain * 2. + seed), 8.);
                    float frost = veins * (.66 + .22 * sin(4. * age + d * 14.)) + .36 * grain + needles * .42;
                    float rim = exp(-22. * abs(front - .05 - d));
                    tint = mix(vec3(.09,.43,.84), vec3(.76,.97,1.), clamp(frost + rim + crack, 0., 1.));
                    alpha *= (1. - smoothstep(front - .23, front, d)) * (.19 + .52 * frost + .3 * rim + .15 * crack);
                } else {
                    float h = face.y;
                    float glint = max(0., 1. - 10. * abs(h + .36 * coord.x - mod(age * .93, 2.2) + .27));
                    tint = mix(vec3(.015,.16,.46), vec3(.38,.84,1.), face.x * .65 + h * .55);
                    tint = mix(tint, vec3(.9,1.,1.), min(1., smoothstep(.64, 1., h) + .42 * glint + .74 * crack));
                    alpha *= .48 + .38 * h;
                }
                gl_FragColor = vec4(tint, alpha);
            }`,
    }, {attributes: ['position', 'uv', 'uv2', 'freeze'], uniforms: ['world', 'viewProjection', 'view', 'time'], needAlphaBlending: true})
    material.backFaceCulling = false
    mesh.material = material
    const matrices = new Float32Array(CAPACITY * 16)
    const timing = new Float32Array(CAPACITY * 4)
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, false)
    mesh.thinInstanceSetBuffer('freeze', timing, 4, false)
    mesh.thinInstanceCount = 0
    // Sample the animated boots only at emission. Existing vapour keeps drifting
    // in world space even if the actor turns or lifts the foot again.
    const leftBoot = Vector3.Zero(), rightBoot = Vector3.Zero()
    const mist = createElementalLayer(scene, 'frostbiteMist', 'frost', leftBoot, 56)
    mist.minLifeTime = .22
    mist.maxLifeTime = .39
    mist.addSizeGradient(0, .13, .22)
    mist.addSizeGradient(.42, .29, .45)
    mist.addSizeGradient(1, .44, .64)
    mist.startPositionFunction = (_, out) => {
        out.copyFrom(Math.random() < .5 ? leftBoot : rightBoot)
        out.addInPlaceFromFloats((Math.random() - .5) * .17, Math.random() * .16, (Math.random() - .5) * .17)
    }
    mist.startDirectionFunction = (_, out) => {
        out.set((Math.random() - .5) * .52, .18 + Math.random() * .58, (Math.random() - .5) * .52)
    }
    mist.start()
    return {mesh, material, matrices, timing, mist, leftBoot, rightBoot}
}

export class FrostbiteStatusEffect implements CharacterEffect {
    readonly positionOffset = Vector3.Zero()
    private ice?: ReturnType<typeof createIce>
    private started = 0
    private readonly last = Vector3.Zero()
    private readonly planted = Vector3.Zero()
    private left?: TransformNode | null
    private right?: TransformNode | null
    private lastFoot?: TransformNode
    private lastStep = -1
    private lastMotion = 0
    private crown = -1
    private next = 0

    constructor(readonly target: EffectTarget, private readonly groundHeight: GroundHeight) {}

    onStart(time: number) {
        this.started = time
    }

    onUpdate(time: number) {
        const anchor = this.target.getEffectAnchorNode()
        if (!anchor || !this.target.isEffectVisible()) return
        const now = (time - this.started) / 1000
        const pos = anchor.getAbsolutePosition()
        const distance = (this.last.x - pos.x) ** 2 + (this.last.z - pos.z) ** 2
        if (!this.ice || distance > 1.5 ** 2 || Math.abs(this.last.y - pos.y) > 1.5) {
            // Teleports start a fresh patch, with no trail across the map.
            this.ice ??= createIce(anchor.getScene())
            this.ice.mist.reset()
            this.ice.mesh.thinInstanceCount = 0
            this.next = 0
            this.left = this.target.getEffectFootNode?.('L')
            this.right = this.target.getEffectFootNode?.('R')
            this.freezeGround(pos, pos.y, now, true)
            this.last.copyFrom(pos)
        } else if (distance > .005 ** 2) {
            this.lastMotion = now
            this.last.copyFrom(pos)
            if (this.crown >= 0 && Vector3.DistanceSquared(this.planted, pos) > .05 ** 2) {
                this.ice.timing[this.crown * 4 + 1] = now
                this.ice.mesh.thinInstanceBufferUpdated('freeze')
                this.crown = -1
            }
            if (this.crown < 0 && now - this.lastStep > .15) this.footfall(pos, now)
        } else if (this.crown < 0 && now - this.lastMotion > .16) {
            this.freezeGround(pos, pos.y, now, true)
        }
        const {leftBoot, rightBoot, mist, material} = this.ice
        leftBoot.copyFrom(this.left?.getAbsolutePosition() ?? pos)
        rightBoot.copyFrom(this.right?.getAbsolutePosition() ?? pos)
        mist.emitRate = this.crown < 0 ? 78 : 12
        material.setFloat('time', now)
    }

    private footfall(pos: Vector3, now: number) {
        const left = this.left?.getAbsolutePosition(), right = this.right?.getAbsolutePosition()
        if (left && right) {
            const foot = left.y < right.y ? this.left! : this.right!
            const ankle = foot.getAbsolutePosition()
            // Wait for contact in the run cycle, not the airborne crossing.
            if (foot !== this.lastFoot && ankle.y < pos.y + .125 && Math.abs(left.y - right.y) > .012) {
                this.freezeGround(ankle, pos.y, now, false)
                this.lastFoot = foot
                return
            }
        }
        // A sliding character or a culled rig may not have a new planted foot.
        if (Vector3.DistanceSquared(this.planted, pos) > .72 ** 2 && now - this.lastStep > .46) {
            this.freezeGround(pos, pos.y, now, false)
        }
    }

    private freezeGround(point: Vector3, floor: number, now: number, standing: boolean) {
        const {mesh, matrices, timing} = this.ice!
        const slot = this.next
        this.next = (slot + 1) % CAPACITY
        const {x, z} = point
        const height = this.groundHeight(x, z)
        const y = height !== undefined && Math.abs(height - floor) < .44 ? height : floor
        // Fit a tangent plane once at contact. Ignore cliff edges and steps.
        const slope = (dx: number, dz: number) => {
            const a = this.groundHeight(x + dx, z + dz) ?? y
            const b = this.groundHeight(x - dx, z - dz) ?? y
            return Math.abs(a - b) < .32 ? (a - b) / .5 : 0
        }
        const seed = (now * 7.31 + slot * 1.7) % (2 * Math.PI)
        const c = Math.cos(seed), s = Math.sin(seed)
        const sx = slope(.25, 0), sz = slope(0, .25)
        matrices.set([c, c * sx + s * sz, s, 0, 0, 1, 0, 0, -s, c * sz - s * sx, c, 0, x, y, z, 1], slot * 16)
        timing.set([now, standing ? STANDING : now + .13, standing ? 1 : 0, seed], slot * 4)
        mesh.thinInstanceCount = Math.max(mesh.thinInstanceCount, slot + 1)
        mesh.thinInstanceBufferUpdated('matrix')
        mesh.thinInstanceBufferUpdated('freeze')
        this.planted.copyFrom(point)
        if (standing) {
            this.crown = slot
            this.lastFoot = undefined
            this.lastStep = -1
        } else {
            this.lastStep = now
        }
    }

    isFinished() { return false }

    onEnd() {
        this.ice?.mist.dispose()
        this.ice?.mesh.dispose(false, true)
        this.ice = undefined
    }
}
