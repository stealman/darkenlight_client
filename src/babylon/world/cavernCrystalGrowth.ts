import {Matrix, Ray, Vector3} from '@babylonjs/core'
import {CAVERN_FACE_RANGE_SIZE, type CavernFaceMesh, type CavernRockMesh} from './cavernChunks'
import {cavernRandom} from './cavernDecoration'
import type {CrystalPlacement} from '@game/world/statics/cavernCrystal'

type Rock = CavernFaceMesh & Partial<Pick<CavernRockMesh, 'surface' | 'biomeWeights'>>
type Contact = {root: Vector3, normal: Vector3, rock?: Rock, vertex?: number}
export type CrystalMount = Contact & {floor: number, sample?: (side: number, rise: number) => Contact | undefined}
export type CrystalBlade = {matrix: Matrix, biome: Vector3, slab: number, damp: number, emission: number}

// Keep the clock continuous across streaming, detail changes and light handoffs.
export function crystalPulse(x: number, z: number, worldId: number) {
    const period = 2.2 + cavernRandom(x, z, worldId + 971)
    return {speed: 2 * Math.PI / period, phase: 2 * Math.PI * cavernRandom(x, z, worldId + 972), amplitude: .09}
}

// Probe the generated triangles, including the projecting slabs omitted from the height grid.
// Keep the patch search local even when a rosette straddles a chunk boundary.
export function fitCrystal(x: number, z: number, floor: number, face: {x: number, z: number}, rocks: Rock[],
    height: number, origin = Vector3.Zero(), placement: CrystalPlacement = 'wall'): CrystalMount | undefined {
    const outward = new Vector3(face.x, 0, face.z)
    const ray = new Ray(Vector3.Zero(), outward.negate(), 2.85)
    const a = new Vector3(), b = new Vector3(), c = new Vector3()
    const patches: {rock: Rock, offset: number}[] = []
    for (const rock of rocks) {
        const {ranges} = rock
        for (let i = 0; i < ranges.length; i += CAVERN_FACE_RANGE_SIZE) {
            if (ranges[i+2] <= x + 1.5 && ranges[i+5] >= x - 1.5 && ranges[i+4] <= z + 1.5 && ranges[i+7] >= z - 1.5
                && ranges[i+6] > floor - 1.5) patches.push({rock, offset: i})
        }
    }
    if (!patches.length) return
    function intersect(minY: number, maxY: number): Contact | undefined {
        let nearest = ray.length, hitRock: Rock | undefined, vertex = 0
        const normal = new Vector3()
        for (const {rock, offset: i} of patches) {
            const {positions, indices, ranges} = rock
            if (maxY < ranges[i+3] || minY > ranges[i+6]) continue
            const limit = ranges[i] + ranges[i+1]
            for (let k = ranges[i]; k < limit; k += 3) {
                const ia = indices[k] * 3, ib = indices[k+1] * 3, ic = indices[k+2] * 3
                if (maxY < Math.min(positions[ia+1], positions[ib+1], positions[ic+1])
                    || minY > Math.max(positions[ia+1], positions[ib+1], positions[ic+1])) continue
                Vector3.FromArrayToRef(positions, ia, a)
                Vector3.FromArrayToRef(positions, ib, b)
                Vector3.FromArrayToRef(positions, ic, c)
                const hit = ray.intersectsTriangle(a, b, c)
                if (!hit || hit.distance < 0 || hit.distance >= nearest) continue
                nearest = hit.distance
                hitRock = rock
                vertex = indices[k]
                Vector3.CrossToRef(b.subtractInPlace(a), c.subtractInPlace(a), normal)
            }
        }
        if (!hitRock) return
        normal.normalize()
        if (Vector3.Dot(normal, ray.direction) > 0) normal.negateInPlace()
        if (placement === 'wall') normal.addInPlace(outward.scale(.42)).normalize()
        return {root: ray.origin.add(ray.direction.scale(nearest)).addInPlace(origin), normal, rock: hitRock, vertex}
    }
    function probe(side: number, y: number) {
        ray.origin.set(x + face.x * 1.5 + face.z * side, y, z + face.z * 1.5 - face.x * side)
        return intersect(y, y)
    }
    if (placement !== 'wall') {
        // Find the edge at ankle height first, then project each foot down onto the ledge.
        const edge = placement === 'wallBase' && probe(0, floor + .24)
        const reach = edge ? (edge.root.x - origin.x - x) * face.x + (edge.root.z - origin.z - z) * face.z : .6
        let distance = placement === 'floor' ? 0 : Math.max(.18, Math.min(.95, reach + .10))
        ray.direction.set(0, -1, 0)
        const anchor = new Vector3()
        function ground(dx: number, dz: number) {
            ray.origin.set(x + face.x * distance + anchor.x + dx, floor + .75, z + face.z * distance + anchor.z + dz)
            const hit = intersect(floor - .85, floor + .75)
            if (!hit || hit.normal.y < .18 || hit.root.y < floor - .85) return
            return hit
        }
        let mount = ground(0, 0)
        if (placement === 'wallBase') {
            while (distance < 1 && (!mount || mount.root.y > floor + .37)) {
                distance = Math.min(1, distance + .12)
                mount = ground(0, 0)
            }
        }
        // A seam or a nearly vertical facet can cover the tile centre. Keep the whole fan on the same ledge.
        if (!mount) {
            for (const radius of [.12, .24, .38]) {
                for (let i = 0; i < 8 && !mount; i++) {
                    const angle = i * Math.PI / 4
                    anchor.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius)
                    mount = ground(0, 0)
                }
                if (mount) break
            }
        }
        if (!mount) return
        return {...mount, floor, sample: ground}
    }
    // Compress all five levels on low foreground banks, keeping a margin at the crest.
    let top = 2.85
    while (top > .2 && !probe(0, floor + top)) top -= .16
    if (top > .2) {
        const base = Math.min(.50, top * .28)
        const y = floor + base + (top * .92 - base) * (height - 1) / 4
        const mount = probe(0, y)
        if (mount) return {...mount, floor, sample: (side, rise) => mount.root.y + rise > floor + .06
            ? probe(side, mount.root.y + rise) : undefined}
    }
    // A ridge on a descending terrace can lie entirely below the adjacent floor.
    // Sample its upper face and order the contacts by actual elevation.
    ray.direction.set(0, -1, 0)
    function fromAbove(side: number, distance: number) {
        ray.origin.set(x + face.x * distance + face.z * side, floor + 1.35,
            z + face.z * distance - face.x * side)
        return intersect(floor - 1.5, floor + 1.35)
    }
    const ridge: {hit: Contact, distance: number}[] = []
    for (const distance of [.34, .17, 0, -.17, -.34]) {
        const hit = fromAbove(0, distance)
        if (hit) ridge.push({hit, distance})
    }
    if (!ridge.length) return
    ridge.sort((a, b) => a.hit.root.y - b.hit.root.y)
    const anchor = ridge[Math.round((ridge.length - 1) * (height - 1) / 4)]
    return {...anchor.hit, floor, sample: (side, rise) => fromAbove(side, anchor.distance - rise)}
}

const bladeCounts = [1, 2, 4, 7, 11]
const lengths = [.53, .68, .87, 1.09, 1.32]

export function crystalRosette(mount: CrystalMount, size: number, x: number, z: number, worldId: number,
    placement: CrystalPlacement = 'wall', face = {x: 0, z: 0}) {
    const length = lengths[size - 1]
    let salt = worldId * 7919
    const random = () => cavernRandom(x, z, ++salt)
    const lean = (random() - .5) * .85
    const slope = (random() - .5) * 1.25
    const blades: CrystalBlade[] = []
    function grow({root, normal, rock, vertex = 0}: Contact, angle: number, tilt: number,
        height: number, width: number, emission: number) {
        const side = placement === 'wall' ? Vector3.Cross(Vector3.Up(), normal).normalize()
            : Vector3.Cross(Vector3.Forward(), normal).normalize()
        const up = Vector3.Cross(normal, side)
        const along = up.scale(Math.cos(angle)).addInPlace(side.scale(Math.sin(angle)))
        const axis = along.scale(Math.cos(tilt)).addInPlace(normal.scale(Math.sin(tilt)))
        const across = Vector3.Cross(axis, normal).normalize()
        const depth = Vector3.Cross(across, axis)
        const matrix = Matrix.FromXYZAxesToRef(across.scale(width), axis.scale(height),
            depth.scale(width * (.64 + random() * .28)), Matrix.Identity())
        matrix.setTranslation(root.subtract(normal.scale(height * .07)))
        const biome = rock?.biomeWeights?.length ? Vector3.FromArray(rock.biomeWeights, vertex * 3).scaleInPlace(1/255) : Vector3.Zero()
        blades.push({matrix, biome, slab: rock?.surface?.[vertex*4+2] ?? 0, damp: rock?.surface?.[vertex*4+1] ?? 0, emission})
    }
    if (placement !== 'wall') {
        const wall = placement === 'wallBase'
        const span = length * (wall ? 1.29 : 1.52)
        const azimuth = wall ? Math.atan2(-face.x, face.z) : random() * Math.PI * 2
        function sprout(contact: Contact, angle: number, tilt: number, h: number, width: number, light: number) {
            // Gravity keeps the tallest tips upright even on a steep shelf.
            const normal = Vector3.Lerp(Vector3.Up(), contact.normal, .23).normalize()
            grow({...contact, normal}, angle, Math.PI / 2 - tilt, h, width, light)
        }
        sprout(mount, azimuth + lean, wall ? .32 : .13, span, length * .204, 1)
        const count = bladeCounts[size - 1]
        for (let i = 1; i < count + size + 1; i++) {
            const small = i >= count
            const angle = azimuth + (wall ? (i % 2 ? -1 : 1) * (.24 + random() * 1.39)
                : i * 2.39996 + random() * .32)
            const radius = length * (small ? .47 + .32 * random() : .09 + .16 * random())
            const hit = mount.sample?.(-Math.sin(angle) * radius, Math.cos(angle) * radius)
            const foot = hit && Math.abs(hit.root.y - mount.root.y) < (small ? .32 : .20) ? hit : undefined
            if (small && !foot) continue
            const h = span * (small ? .12 + .14 * random() : .84 - i * .041 + (random() - .5) * .19)
            const tilt = .25 + random() * .42 + (small ? .05 : i * .025)
            sprout(foot ?? mount, angle, tilt, h, h * (small ? .21 : .13 + .055 * random()), small ? .68 : .86 + random() * .13)
            if (small && foot && random() > .5) sprout(foot, angle + 1.8, .39, h * .65, h * .15, .55)
        }
        return blades
    }
    grow(mount, lean, .73 + .24 * random(), length, .19 * length, 1)
    // Spread irregular fans along a tilted seam. Each foot and axis follows its own facet.
    const count = bladeCounts[size - 1]
    for (let i = 1; i < count; i++) {
        const sign = i % 2 ? -1 : 1
        const angle = sign * (.47 + (i - 1) * .207 + random() * .34)
        const offset = Math.sin(angle) * length * (.11 + .16 * random())
        const rise = slope * offset + length * (.14 * random() - .11)
        const contact = mount.sample?.(offset, rise)
        const foot = contact && Vector3.DistanceSquared(contact.root, mount.root) < length * length * .24 ? contact : mount
        const h = length * (.88 - i * .046 + (random() - .5) * .22)
        grow(foot, angle + lean, .62 + .64 * random(), h, h * (.17 + random() * .09), .81 + random() * .18)
    }
    if (!mount.sample) return blades
    // Smaller offshoots break up the silhouette. Skip gaps and deep crevices instead of bridging air.
    for (let i = 0; i < size + 1; i++) {
        const sign = i % 2 ? -1 : 1
        const offset = sign * length * (.37 + random() * .46)
        const contact = mount.sample(offset, slope * offset + length * (random() - .5) * .75)
        if (!contact || Vector3.DistanceSquared(contact.root, mount.root) > length * length * 1.46) continue
        const h = length * (.19 + .18 * random())
        grow(contact, lean + sign * random() * 1.24, .69 + .5 * random(), h, h * .25, .71)
        if (random() > .52) grow(contact, lean - sign * .52, .94, h * .68, h * .17, .58)
    }
    return blades
}
