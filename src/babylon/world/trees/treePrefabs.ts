import { Matrix, Quaternion, Vector3 } from '@babylonjs/core'
import { addModelPiece, makeWoodSpans, randomStream } from './treeGenerator'
import type { TreeModel, TreePiece, TreeVariant } from './treeGenerator'
import { DARK_BARK, isRareTree, TREE_DEFAULT_SEED, TREE_PROTOTYPE_FACE_BUDGET, TREE_SHAPE_FACES, TREE_SPECIES } from './treeSpecies'
import type { TreeSpecies, TreeSurfaceDetail } from './treeSpecies'
import { rareTreePrefab } from './rareTreePrefab'
import type { TreeFoliage } from '@game/world/treeAppearance'
import conifers from './coniferPrefabs.json'
import branches from './branchPrefabs.json'
import willow from './willowPrefabs.json'

const skeletons = {...conifers, ...branches, willow}
export const TREE_PREFAB_COUNT = skeletons.fir.length
const limits = {LOW: 1800, MEDIUM: 3100, HIGH: 4900}
const snowShare = {LOW: .15, MEDIUM: .21, HIGH: .28}

function model(): TreeModel {
    return {shapes: new Map(), triangles: 0}
}

// Prefer the central spray of every bough before adding side shoots. Sample partial
// layers evenly along the whole trunk so the leader survives at lower detail.
function distribute(target: TreeModel, layer: TreePiece[], limit: number) {
    if (!layer.length) return
    const count = Math.min(layer.length, Math.floor((limit - target.triangles) / TREE_SHAPE_FACES[layer[0].shape]))
    for (let i = 0; i < count; i++) {
        const part = layer[Math.floor((i + .5) * layer.length / count)]
        addModelPiece(target, part, part.shape)
    }
}

export function isConifer(kind: TreeSpecies) {
    return kind === 'fir' || kind === 'spruce' || kind === 'evergreen'
}

function crown(kind: TreeSpecies, snowy: boolean, density: TreeFoliage) {
    const conifer = isConifer(kind)
    const foliage = snowy && !conifer && !isRareTree(kind) ? 'NONE' : density
    return {foliage, snow: snowy && conifer && foliage !== 'NONE'}
}

// Four orientations share the same branch geometry and bounds. Each orientation
// gets its own packed instance templates when it first enters the viewport.
const prefabs = new Map<string, TreeVariant[]>()
export function worldTreePrefab(kind: TreeSpecies, slot: number, turn: number, snowy: boolean, density: TreeFoliage, darkBark = false) {
    // Winter still strips deciduous trees. Snow caps are opt-in in the preview only.
    const {foliage} = crown(kind, snowy, density)
    const bark = darkBark ? DARK_BARK : TREE_SPECIES[kind].bark
    const key = `${kind}/${slot}/${foliage}/${bark}`
    let rotations = prefabs.get(key)
    if (!rotations) {
        const base = treePrefab(kind, slot, TREE_DEFAULT_SEED, false, foliage, bark)
        rotations = [base]
        prefabs.set(key, rotations)
    }
    return rotations[turn] ??= {...rotations[0], yaw: rotations[0].yaw + turn * Math.PI / 2}
}

export function treePrefab(kind: TreeSpecies, index: number, seed: number, snowy: boolean, density: TreeFoliage,
                           bark: number = TREE_SPECIES[kind].bark): TreeVariant {
    const slot = index % TREE_PREFAB_COUNT
    if (isRareTree(kind)) return rareTreePrefab(kind, slot, seed, density)
    // Reshape Greyvein's skeleton before adding leaves. Extend the underground
    // ends a little further so the roots meet the rounded edges of terraces.
    const source = skeletons[kind][slot]
    const paths = bark === DARK_BARK && (kind === 'twisted' || kind === 'autumn')
        ? source.map(path => path.map(([x, y, z, r]) => [x * .88, y * (y < 0 ? 2.25 : 1.14), z * .88, r * .8]))
        : source
    const height = paths[0][paths[0].length - 1][1]
    const species = TREE_SPECIES[kind]
    const spruce = kind === 'spruce'
    const pine = kind === 'evergreen', birch = kind === 'birch'
    const tiered = spruce || kind === 'fir'
    const {foliage, snow} = crown(kind, snowy, density)
    const sparseLayers = tiered ? {LOW: 1, MEDIUM: 3, HIGH: 3}
        : pine || kind === 'willow' ? {LOW: 2, MEDIUM: 3, HIGH: 4} : {LOW: 1, MEDIUM: 2, HIGH: 2}
    const next = randomStream(seed ^ Math.imul(slot + 1, 0x27d4eb2d))
    const range = (low: number, high: number) => low + (high - low) * next()
    // Keep the first view of the bent leader in profile in the ISO camera.
    const yaw = range(0, Math.PI * 2) + (pine || kind === 'twisted' ? Math.PI / 2 : 0)
    const models = {LOW: model(), MEDIUM: model(), HIGH: model(), SHADOW: model()}
    const sprays: TreePiece[][] = []
    const caps: TreePiece[][] = [[], []]
    let spread = 0
    const details: TreeSurfaceDetail[] = ['LOW', 'MEDIUM', 'HIGH']

    function addWillowCrown(points: Vector3[], wood: ReturnType<typeof makeWoodSpans>) {
        const primary = points.length === 5
        if (primary || (foliage === 'NONE' && points.length === 3)) {
            for (const part of wood) addModelPiece(models.SHADOW, part, 'wood3')
        }
        const tip = points[points.length - 1]
        const bend = points[points.length - 2]
        const heading = Math.atan2(tip.x - bend.x, tip.z - bend.z)
        spread = Math.max(spread, Math.hypot(tip.x, tip.z) + .78)
        // Keep the drape and the arched crown together even at the lowest detail.
        const fall = Math.min(tip.y - .46, range(1.75, 3.04)) * (primary ? 1 : .86)
        for (let j = 0; j < 9; j++) {
            const arch = j % 3 === 1
            const angle = heading + (j ? j * 2.4 + range(-.32, .32) : 0)
            const pitch = arch ? range(-.49, .24) : range(.98, 1.44)
            const rotation = Quaternion.RotationYawPitchRoll(angle, pitch, range(-1.22, 1.22))
            const anchor = Vector3.Lerp(bend, tip, arch ? range(0, .35) : j ? next() : .81)
            const scale = arch ? new Vector3(.69, .56, range(.86, 1.24))
                : new Vector3(j ? range(.21, .35) : .43, .46, fall * (j ? range(.52, .94) : .85))
            const card: TreePiece = {shape: 'birchCard', matrix: Matrix.Compose(scale, rotation, anchor),
                radius: 0, length: scale.z, taper: arch ? .97 : range(.62, .94), grain: next() * 37,
                palette: species.foliage, tint: range(.94, 1.28)}
            if (foliage !== 'NONE') (sprays[j] ??= []).push(card)
            if (!j && foliage !== 'NONE') {
                const matrix = Matrix.Scaling(1.6, 1, 1).multiply(card.matrix)
                addModelPiece(models.SHADOW, {...card, matrix}, card.shape)
            }
        }
    }

    function addForkedCrown(points: Vector3[], trunk: boolean, wood: ReturnType<typeof makeWoodSpans>) {
        const primary = points.length === 5
        const tip = points[points.length - 1]
        const start = points[points.length - 2]
        const heading = Math.atan2(tip.x - start.x, tip.z - start.z)
        spread = Math.max(spread, Math.hypot(tip.x, tip.z) + .75)
        if (primary) {
            for (const part of wood) addModelPiece(models.SHADOW, part, 'wood3')
            for (let j = 1; pine && j < points.length; j++) {
                const base = points[j - 1]
                const axis = points[j].subtract(base)
                const span = axis.length()
                if (Math.abs(axis.y) > span * .79) continue
                const grain = next() * 37
                if (!snow) continue
                const radius = wood[j - 1].radius
                const width = Math.max(.048, radius * 1.26)
                const position = base.add(axis.scale(.045))
                position.y += radius * .96
                const rotation = Quaternion.RotationYawPitchRoll(Math.atan2(axis.x, axis.z),
                    -Math.asin(axis.y / span) - .08, 0)
                const scale = new Vector3(width, width * .74, span * .84)
                caps[1].push({shape: 'snowCap', matrix: Matrix.Compose(scale, rotation, position),
                    radius: 0, length: scale.z, taper: 1, grain, tint: .91, palette: 0})
            }
        }
        if (!primary && !trunk) {
            if (foliage === 'NONE') {
                for (const part of wood) addModelPiece(models.SHADOW, part, 'wood3')
            } else if (pine) {
                // Link the lobes of the open pine crown back to the main limbs.
                const [link] = makeWoodSpans([points[0], tip], [wood[0].radius, .012], bark, 1, a => a)
                addModelPiece(models.SHADOW, link, 'wood3')
            }
            // Secondary shoots hang down on birch, fork upwards on bare wood.
            for (const sign of [-1, 1]) {
                const base = Vector3.Lerp(start, tip, range(.12, .83))
                const a = heading + sign * range(.54, 1.35)
                const axis = new Vector3(Math.sin(a), birch ? -.76 : pine ? .12 : .74, Math.cos(a))
                const bend = base.add(axis.scale(range(.13, .32)))
                const end = bend.add(axis.scale(range(.11, .26)))
                end.y += birch ? -.27 : pine ? .04 : .17
                end.x += range(-.14, .14)
                const shoots = makeWoodSpans([base, bend, end], [.012, .007, .001], bark, .88, range)
                for (const twig of shoots) {
                    addModelPiece(models.HIGH, twig, 'wood3')
                    if (sign === 1) addModelPiece(models.MEDIUM, twig, 'wood3')
                }
            }
        }
        const anchor = Vector3.Lerp(start, tip, pine ? .38 : .68)
        const size = (pine ? 1.06 : birch ? .71 : kind === 'autumn' ? .64 : .77)
            * (primary || trunk ? 1.17 : 1) * range(.82, 1.12) * (bark === DARK_BARK ? .76 : 1)
        const bank = range(-.36, .36)
        const count = pine || birch ? 7 : 6
        for (let j = 0; j < count; j++) {
            const a = heading + (j ? j * 2.4 + range(-.24, .24) : 0)
            const pitch = pine ? range(-.22, .21) : birch ? range(.09, .96) : range(-.68, .47)
            const rotation = Quaternion.RotationYawPitchRoll(a, pitch, bank + range(-.38, .38))
            const scale = new Vector3(pine ? .59 : .53, .49, j ? range(.57, .96) : 1).scaleInPlace(size)
            const position = Vector3.Lerp(anchor, tip, j ? next() : 0)
            const card: TreePiece = {
                matrix: Matrix.Compose(scale, rotation, position), palette: bark === DARK_BARK && kind === 'twisted' ? DARK_BARK : species.foliage,
                tint: pine ? range(1.02, 1.31) : birch ? range(.78, 1.11) : range(.88, 1.26),
                taper: range(.81, 1.09), length: scale.z, grain: next() * 37, radius: 0,
                shape: pine ? 'coniferCard' : kind === 'autumn' ? 'foliageCard' : 'birchCard',
            }
            if (bark === DARK_BARK && kind === 'autumn') card.tint *= .54
            if (!j && foliage !== 'NONE') {
                const width = foliage === 'LOW' ? 1.46 : 2.08
                const volume = scale.multiplyByFloats(width, width, 1.05)
                addModelPiece(models.SHADOW, {...card, matrix: Matrix.Compose(volume, rotation, position)},
                    pine ? 'boughShadow' : card.shape)
            }
            if (foliage !== 'NONE') (sprays[j] ??= []).push(card)
            if (snow && j < 2) {
                const top = position.clone()
                top.y += .14 * size
                const capScale = scale.scale(.74)
                caps[0].push({...card, matrix: Matrix.Compose(capScale, rotation, top),
                    shape: 'snowCap', length: capScale.z, tint: .97, taper: 1})
            }
        }
    }

    function addTier(points: Vector3[]) {
        const [origin, elbow, tip] = points
        const axis = tip.subtract(origin)
        const reach = Math.hypot(axis.x, axis.z)
        const length = Math.max(.39, reach * 1.14 + .12)
        spread = Math.max(spread, length * 1.25)
        const angle = Math.atan2(axis.x, axis.z)
        const tilt = -Math.atan2(axis.y, reach) - .09
        const roll = range(-.28, .28)
        const tint = (spruce ? 1.01 : 1.03) + origin.y / height * .21 + range(-.05, .09)
        const along = (t: number) => t < .5 ? Vector3.Lerp(origin, elbow, 2 * t) : Vector3.Lerp(elbow, tip, 2 * t - 1)

        function spray(t: number, width: number, depth: number, span: number, turn: number, pitch: number,
            bank: number, shade: number, cap = false): TreePiece {
            const position = along(t)
            position.y += length * (cap ? .129 : .01)
            const rotation = Quaternion.RotationYawPitchRoll(angle + turn, tilt + pitch, bank)
            // Narrow the hanging spruce sprays. Their overlap costs fill rate even at low face counts.
            const scale = new Vector3(width * (spruce ? .92 : 1), depth, span).scaleInPlace(length)
            return {matrix: Matrix.Compose(scale, rotation, position), length: scale.z, radius: 0,
                palette: species.foliage, tint: shade, taper: cap ? 1 : range(.86, 1.06), grain: next() * 37,
                shape: cap ? 'snowCap' : 'coniferCard'}
        }

        const side = next() < .5 ? -1 : 1
        const flare = range(.47, .77)
        const central = spray(.01, .58, .51, 1, 0, 0, roll, tint)
        const layer = [central]
        for (const sign of [side, -side]) {
            layer.push(spray(.17, .37, .49, .72, sign * flare, .07, -sign * .37, tint * .96))
        }
        if (!spruce) layer.push(spray(.31, .45, .45, .78, range(-.12, .12), -.08, roll - .31, tint * 1.07))
        for (const sign of [side, -side]) {
            layer.push(spray(.49, .29, .45, .55, sign * .54, .12, -sign * .49, tint * 1.06))
        }
        if (spruce) {
            for (const sign of [side, -side]) {
                layer.push(spray(.26, .24, .45, .67, sign * .62, .68, -sign * .53, tint * .94))
            }
        }
        layer.forEach((card, j) => (sprays[j] ??= []).push(card))
        if (foliage !== 'NONE') {
            // Cover the flanking shoots as well as the central spray with one masked caster.
            const matrix = Matrix.Scaling(foliage === 'LOW' ? 1.12 : 1.38, 1.12, 1).multiply(central.matrix)
            addModelPiece(models.SHADOW, {...central, matrix}, 'boughShadow')
        }
        // Generate the same random sequence on dry ground so changing the weather preserves the crown.
        caps[0].push(spray(range(.13, .29), range(.32, .48), range(.32, .47), range(.53, .74),
            range(-.09, .09), .058, roll * .42, range(.86, 1.02), true))
        if (length > 1) caps[1].push(spray(.23, .29, .32, .55, side * flare, .11, -side * .19, .91, true))
    }

    // Blender skeletons start with the leader and five roots. Forked trees then
    // have a five-point primary limb followed by its three lateral forks.
    for (const [i, path] of paths.entries()) {
        const trunk = i === 0, root = i > 0 && i <= 5
        const points = path.map(p => Vector3.FromArray(p))
        if (kind === 'fir' && !trunk && !root) {
            const base = points[0]
            const flare = .21 * Math.max(0, Math.min(1, (.63 - base.y / height) / .48))
            for (const point of points) {
                point.x += (point.x - base.x) * flare
                point.z += (point.z - base.z) * flare
            }
        }
        const wood = makeWoodSpans(points, path.map(p => p[3]), bark, birch ? 1.1 : .97, range)
        for (const part of wood) {
            part.trunk = trunk
            if (trunk) addModelPiece(models.SHADOW, part, part.radius > .23 ? 'wood6' : 'wood3')
            for (const detail of details) {
                const wide = trunk && part.radius > (detail === 'HIGH' ? .095 : .21) && detail !== 'LOW'
                const medium = trunk || (detail === 'HIGH' && part.radius > .041)
                    || (detail === 'MEDIUM' && part.radius > .089)
                addModelPiece(models[detail], part, wide ? 'wood16' : medium ? 'wood6' : 'wood3')
            }
        }
        if (root) continue
        if (kind === 'willow') addWillowCrown(points, wood)
        else if (!tiered) addForkedCrown(points, trunk, wood)
        else if (!trunk && points.length === 3) addTier(points)
    }
    for (const detail of details) {
        const target = models[detail]
        const budget = (tiered ? limits : TREE_PROTOTYPE_FACE_BUDGET)[detail]
        if (snow) {
            const capLimit = Math.min(budget - (sprays[0]?.length ?? 0) * TREE_SHAPE_FACES.coniferCard,
                target.triangles + budget * snowShare[detail])
            for (const layer of caps) distribute(target, layer, capLimit)
        }
        if (foliage === 'NONE') continue
        const layerCount = foliage === 'LOW' ? sparseLayers[detail] : sprays.length
        for (const layer of sprays.slice(0, layerCount)) distribute(target, layer, budget)
    }
    return {height, rootRadius: paths[0][0][3], yaw, spread, models}
}
