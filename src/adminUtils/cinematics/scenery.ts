import { Mesh, Scene, Vector3, VertexData } from '@babylonjs/core'
import { CustomMaterial } from '@babylonjs/materials'
import { terrainNoiseShader } from '@/babylon/world/terrainNoiseShader'

export type Point = [number, number, number]
export enum Finish {
    Stone,
    Blocks,
    Paving,
    Tiles,
    Wood,
    Glow,
}
export const oak = 0x56372b,
    gold = 0xe7b15d,
    wine = 0x942539,
    iron = 0x343139
export const sides = [-1, 1]

export function randomSequence(seed: number) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 0x100000000
    }
}

// One static batch per set. Surface coordinates are in metres, independent of the size of each face.
function surfaceMaterial(scene: Scene) {
    const m = new CustomMaterial('scenery', scene)
    m.backFaceCulling = false
    m.twoSidedLighting = true
    m.specularColor.setAll(0.055)
    m.specularPower = 18
    m.maxSimultaneousLights = 6
    m.AddAttribute('surface')
    m.Vertex_Definitions('attribute vec3 surface; varying vec3 vSurface;')
    m.Vertex_MainBegin('vSurface = surface;')
    m.Fragment_Definitions('varying vec3 vSurface;\n' + terrainNoiseShader)
    m.Fragment_Before_Lights(`
        vec2 p = vSurface.xy;
        int kind = int(vSurface.z + .5);
        float broad = terrainNoise(p * 1.65);
        float fine = terrainNoise(p * 17.);
        float dust = terrainNoise(p * 64.);
        float grain = .68 + .26*broad + .18*fine + .16*dust;
        if (kind >= ${Finish.Blocks} && kind <= ${Finish.Tiles}) {
            bool roof = kind == ${Finish.Tiles};
            vec2 size = roof ? vec2(.28,.24) : kind == ${Finish.Paving} ? vec2(.42,.29) : vec2(.87,.41);
            vec2 q = (p + .016 * vec2(fine,broad)) / size;
            q.x += .5 * mod(floor(q.y), 2.);
            vec2 edge = (.5 - abs(fract(q) - .5)) * size;
            float aa = max(.003, length(fwidth(p)) * .42);
            float joint = min(edge.x,edge.y);
            float bevel = smoothstep(-aa, .029 + aa, joint);
            grain *= (.77 + .33 * terrainHash(floor(q))) * mix(.43,1.12,bevel);
            grain *= roof ? .74 + fract(q.y)*.45 : 1.;
            grain = mix(grain, .91, smoothstep(.055,.18,aa));
        } else if (kind == ${Finish.Wood}) {
            grain *= .72 + .52 * terrainNoise(vec2(p.x*46. + broad*3.,p.y*2.));
        }
        baseColor.rgb *= grain;
    `)
    m.Fragment_Before_Fog(`if (kind == ${Finish.Glow}) color.rgb = vColor.rgb;`)
    return m
}

export class Scenery {
    private positions: number[] = []
    private colors: number[] = []
    private indices: number[] = []
    private surface: number[] = []
    private origin = Vector3.Zero()
    private angle = 0

    constructor(readonly scene: Scene) {}

    private world([x, y, z]: Point) {
        const c = Math.cos(this.angle),
            s = Math.sin(this.angle)
        return new Vector3(c * x + s * z, y, c * z - s * x).addInPlace(this.origin)
    }

    at(point: Point, yaw: number, draw: () => void) {
        const previous = this.origin
        this.origin = this.world(point)
        this.angle += yaw
        draw()
        this.angle -= yaw
        this.origin = previous
    }

    face(points: Point[], color: number, finish = Finish.Stone) {
        const offset = this.positions.length / 3
        const a = Vector3.FromArray(points[0])
        const u = Vector3.FromArray(points[1]).subtract(a).normalize()
        const v = Vector3.FromArray(points[points.length - 1]).subtract(a)
        v.subtractInPlace(u.scale(Vector3.Dot(u, v))).normalize()
        for (let i = 0; i < points.length; i++) {
            const point = this.world(points[i])
            this.positions.push(point.x, point.y, point.z)
            const p = Vector3.FromArray(points[i])
            this.surface.push(Vector3.Dot(u, p), Vector3.Dot(v, p), finish)
            this.colors.push((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, 1)
            if (i >= 2) this.indices.push(offset, offset + i - 1, offset + i)
        }
    }

    box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, finish = Finish.Stone) {
        const l = x - w / 2,
            r = x + w / 2,
            b = y - h / 2,
            t = y + h / 2,
            f = z - d / 2,
            k = z + d / 2
        const p: Point[] = [
            [l, b, f],
            [r, b, f],
            [r, t, f],
            [l, t, f],
            [l, b, k],
            [r, b, k],
            [r, t, k],
            [l, t, k],
        ]
        for (const ids of [
            [0, 1, 2, 3],
            [5, 4, 7, 6],
            [1, 5, 6, 2],
            [4, 0, 3, 7],
            [3, 2, 6, 7],
            [4, 5, 1, 0],
        ]) {
            this.face(
                ids.map((i) => p[i]),
                color,
                finish,
            )
        }
    }

    // Tapered logs, spires, columns and small metalwork share the same construction.
    rod(from: Point, to: Point, radius: number, color: number, end = radius, n = 8, finish = Finish.Stone) {
        const a = Vector3.FromArray(from),
            b = Vector3.FromArray(to)
        const axis = b.subtract(a).normalize()
        const right = Vector3.Cross(axis, Math.abs(axis.y) > 0.9 ? Vector3.Forward() : Vector3.Up()).normalize()
        const up = Vector3.Cross(axis, right)
        const start: Point[] = [],
            stop: Point[] = []
        for (let i = 0; i < n; i++) {
            const angle = (2 * Math.PI * (i + 0.5)) / n
            const dir = right.scale(Math.cos(angle)).add(up.scale(Math.sin(angle)))
            start.push(a.add(dir.scale(radius)).asArray() as Point)
            stop.push(b.add(dir.scale(end)).asArray() as Point)
        }
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n
            this.face([start[j], start[i], stop[i], stop[j]], color, finish)
        }
        this.face(start, color, finish)
        this.face(stop.reverse(), color, finish)
    }

    build() {
        const mesh = new Mesh('set', this.scene)
        const normals: number[] = []
        VertexData.ComputeNormals(this.positions, this.indices, normals)
        const data = new VertexData()
        Object.assign(data, { positions: this.positions, indices: this.indices, colors: this.colors, normals })
        data.applyToMesh(mesh)
        mesh.setVerticesData('surface', this.surface, false, 3)
        mesh.material = surfaceMaterial(this.scene)
        mesh.receiveShadows = true
        mesh.freezeWorldMatrix()
        return mesh
    }
}
