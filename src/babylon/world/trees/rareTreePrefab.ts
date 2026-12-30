import { Matrix, Quaternion, Vector3 } from '@babylonjs/core'
import type { TreeFoliage } from '@game/world/treeAppearance'
import { addModelPiece, makeWoodSpans, randomStream, type TreeModel, type TreeVariant } from './treeGenerator'
import { RARE_TREE_SPECIES, type RareTreeSpecies } from './treeSpecies'
import skeletons from './rarePrefabs.json'

function model(): TreeModel {
    return {shapes: new Map(), triangles: 0}
}

// Use the same Blender skeleton and random stream for every LOD. Each twig keeps
// its leading spray at distance, with wider cards replacing the smaller side shoots.
export function rareTreePrefab(kind: RareTreeSpecies, slot: number, seed: number, density: TreeFoliage): TreeVariant {
    const species = RARE_TREE_SPECIES[kind]
    const skeleton = skeletons[kind]
    const next = randomStream(seed ^ Math.imul(slot + 1, 0x27d4eb2d))
    const range = (a: number, b: number) => a + (b - a) * next()
    const yaw = range(0, Math.PI * 2)
    const width = range(.92, 1.06), growth = range(.94, 1.06)
    const models = {LOW: model(), MEDIUM: model(), HIGH: model(), SHADOW: model()}
    const pendulous = kind === 'elven', spire = kind === 'ethereal', cherry = kind === 'cherry'
    const mediumCount = density === 'HIGH' ? 4 : 2
    const count = cherry && density === 'HIGH' ? 6 : mediumCount * 2
    const lowCount = density === 'HIGH' ? 3 : 1
    let height = 0, spread = 0
    for (const group of ['trunk', 'root', 'limb', 'twig'] as const) {
        const trunk = group === 'trunk', twig = group === 'twig'
        for (const path of skeleton[group]) {
            const points = path.map(([x, y, z]) => new Vector3(x * width, y * growth, z * width))
            const wood = makeWoodSpans(points, path.map(p => p[3]), species.bark, 1, range)
            for (const part of wood) {
                part.trunk = trunk
                const r = part.radius
                addModelPiece(models.HIGH, part, r > .11 ? 'wood16' : r > .035 ? 'wood6' : 'wood3')
                addModelPiece(models.MEDIUM, part, trunk && r > .19 ? 'wood16' : r > .074 ? 'wood6' : 'wood3')
                addModelPiece(models.LOW, part, r > .14 ? 'wood6' : 'wood3')
                if (trunk || group === 'limb') addModelPiece(models.SHADOW, part, 'wood3')
            }
            const tip = points[points.length - 1]
            height = Math.max(height, tip.y)
            spread = Math.max(spread, Math.hypot(tip.x, tip.z))
            if (!twig || density === 'NONE') continue
            const base = points[0]
            const heading = Math.atan2(tip.x - base.x, tip.z - base.z)
            const size = range(.76, 1.09) * (kind === 'ebony' ? .82 : cherry ? .91 : 1)
            for (let j = 0; j < count; j++) {
                const end = j === 0
                const a = heading + (end ? 0 : j * 2.4 + range(-.35, .35))
                const cap = pendulous && j % 3 === 1
                const pitch = cherry && end ? range(-1.15, -.31)
                    : cap ? range(-.62, .05) : pendulous ? range(.65, 1.35) : spire ? range(-1.39, -.54)
                    : kind === 'mahogany' ? range(-.48, .34) : range(-.84, .55)
                const rotation = Quaternion.RotationYawPitchRoll(a, pitch, cherry ? range(-1.37, 1.37) : range(-.94, .94))
                // Stagger the short flowering shoots along the last fork, including the underside.
                const along = cherry ? (count - j - next() * .8) / count : end ? .73 : range(0, 1)
                const anchor = Vector3.Lerp(points[points.length - 2], tip, along)
                const length = size * (cherry ? range(.57, .92) : pendulous && !cap ? range(.97, 1.68) : range(.62, .99))
                const breadth = size * (cap ? .54 : pendulous || spire ? .32 : cherry ? range(.33, .45) : .5)
                const palette = cherry && !end && next() < .44 ? 5 : species.foliage
                const grain = 37 * next(), tint = cherry ? range(.83, 1.08) : range(.89, 1.22), taper = range(.82, 1.08)
                const spray = (target: TreeModel, scale: number) => {
                    const dimensions = new Vector3(breadth * scale, size * .5, length * Math.sqrt(scale))
                    addModelPiece(target, {matrix: Matrix.Compose(dimensions, rotation, anchor), length: dimensions.z,
                        tint, grain, palette, radius: 0, taper}, 'rareCard')
                }
                spray(models.HIGH, 1)
                if (j < mediumCount) spray(models.MEDIUM, 1.15)
                if (j < lowCount) spray(models.LOW, 1.22)
                if (end) spray(models.SHADOW, 1.85)
            }
        }
    }
    const crown = density === 'NONE' ? 0 : 1.25
    return {models, yaw, height: height + (pendulous ? 0 : crown), spread: spread + crown, rootRadius: species.radius}
}
