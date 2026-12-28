import {fileURLToPath} from 'node:url'
import {Document, NodeIO} from '@gltf-transform/core'
import {KHRDracoMeshCompression} from '@gltf-transform/extensions'
import draco from 'draco3dgltf'
import {Matrix, Quaternion, Vector3} from '@babylonjs/core'

const directory = fileURLToPath(new URL('../public/models/monsters/skeletons/', import.meta.url))
const io = new NodeIO().registerExtensions([KHRDracoMeshCompression])
    .registerDependencies({'draco3d.decoder': await draco.createDecoderModule()})
const output = new Document()
const scene = output.createScene()
const buffer = output.createBuffer()
const attribute = (type, array) => output.createAccessor().setBuffer(buffer).setType(type).setArray(array)

// Absolute limb angles in the sagittal plane, then splay and twist in degrees.
// Both rigs face +X in bind space. Put the pelvis at the origin and feet towards +Z.
const poses = {
    seated: {
        hips: [-46], chest: [-20, -5], head: [50, -13, -17, -11],
        legs: [[[-92, 12], [-85, 10]], [[-126, -15], [-45, -14]]],
        arms: [[[-19, 34], [-48, 21]], [[-29, -38], [-56, -17]]],
    },
    slumped: {
        hips: [-46, -12], chest: [-25, -13, 0, 27], head: [39, -18, 19, 51],
        legs: [[[-108, 27], [-67, 20]], [[-94, -4], [-82, 6]]],
        arms: [[[-16, 43], [-33, 11]], [[-18, -38], [-62, -52]]],
    },
    back: {
        hips: [-90], chest: [-90], head: [-83, 0, 49],
        legs: [[[-98, 21], [-79, 10]], [[-88, -7], [-85, -12]]],
        arms: [[[-83, 54], [-76, 85]], [[-88, -24], [-119, 67]]],
    },
    front: {
        roll: 180, hips: [-90], chest: [-90], head: [-95, 0, -72],
        legs: [[[-89, 9], [-98, 7]], [[-87, -41], [-99, -4]]],
        arms: [[[-101, 112], [-92, 154]], [[-95, -27], [-96, -50]]],
    },
    side: {
        roll: 86, hips: [-90], chest: [-81], head: [-62, 9, -15],
        legs: [[[-139, -24], [-64, -9]], [[-107, 3], [-65, 4]]],
        arms: [[[-143, -46], [-177, 0, 0, 57]], [[-126, 16], [-174, 12]]],
    },
}

const radians = Math.PI / 180
const turn = (axis, degrees) => Quaternion.RotationAxis(axis, degrees * radians)
function bake(pose, joints, bind, source) {
    const roll = turn(Vector3.Forward(), pose.roll ?? 0)
    const transforms = new Map()
    const joint = (name, parent, [pitch, spread = 0, twist = 0, lean = 0]) => {
        const index = joints.indexOf(name)
        if (index < 0) throw new Error('Missing joint ' + name)
        const pivot = Matrix.FromArray(bind, index * 16).invert().getTranslation()
        const anchor = parent ? Vector3.TransformCoordinates(pivot, transforms.get(parent)) : Vector3.Zero()
        const rotation = roll.multiply(turn(Vector3.Forward(), lean)).multiply(turn(Vector3.Up(), spread)).multiply(turn(Vector3.Right(), pitch))
            .multiply(turn(Vector3.Up(), twist - 90))
        transforms.set(name, Matrix.Translation(-pivot.x, -pivot.y, -pivot.z)
            .multiply(Matrix.Compose(Vector3.One(), rotation, anchor)))
    }
    joint('Bone', null, pose.hips)
    joint('Thorax', 'Bone', pose.chest)
    joint('Bone.001', 'Thorax', pose.head)
    for (const [i, thigh, shin, foot, arm, elbow, hand] of [
        [0, 'Bone.006', 'Bone.010', 'Foot.L', 'Bone.003', 'Bone.004', 'Bone.008'],
        [1, 'Bone.007', 'Bone.011', 'Foot.R', 'Bone.002', 'Bone.005', 'Bone.009'],
    ]) {
        const [upper, lower] = pose.legs[i]
        joint(thigh, 'Bone', upper)
        joint(shin, thigh, lower)
        joint(foot, shin, [lower[0] + (pose === poses.front ? -46 : 13), lower[1], i ? -19 : 23])
        joint(arm, 'Thorax', pose.arms[i][0])
        joint(elbow, arm, pose.arms[i][1])
        joint(hand, elbow, pose.arms[i][1])
    }
    const skin = joints.map(name => transforms.get(name))
    const data = key => source.getAttribute(key)
    const positions = [], normals = []
    let bottom = Infinity
    for (let i = 0; i < data('POSITION').getCount(); i++) {
        const p = Vector3.FromArray(data('POSITION').getElement(i, []))
        const n = Vector3.FromArray(data('NORMAL').getElement(i, []))
        const indices = data('JOINTS_0').getElement(i, [])
        const vertex = Vector3.Zero(), normal = Vector3.Zero()
        data('WEIGHTS_0').getElement(i, []).forEach((weight, k) => {
            if (!weight) return
            const matrix = skin[indices[k]]
            vertex.addInPlace(Vector3.TransformCoordinates(p, matrix).scale(weight))
            normal.addInPlace(Vector3.TransformNormal(n, matrix).scale(weight))
        })
        bottom = Math.min(vertex.y, bottom)
        positions.push(...vertex.asArray())
        normals.push(...normal.normalize().asArray())
    }
    for (let i = 1; i < positions.length; i += 3) positions[i] -= bottom
    return {positions, normals}
}

for (const model of ['soldier', 'watcher']) {
    const root = (await io.read(directory + 'pale-' + model + '.gltf')).getRoot()
    const source = root.listMeshes()[0].listPrimitives()[0]
    const skin = root.listSkins()[0]
    const joints = skin.listJoints().map(j => j.getName())
    const indices = attribute('SCALAR', source.getIndices().getArray())
    const shared = ['TEXCOORD_0', 'COLOR_0'].map(key => {
        const a = source.getAttribute(key)
        return [key, attribute(a.getType(), a.getArray()).setNormalized(a.getNormalized())]
    })
    for (const [pose, angles] of Object.entries(poses)) {
        const {positions, normals} = bake(angles, joints, skin.getInverseBindMatrices().getArray(), source)
        const primitive = output.createPrimitive().setIndices(indices)
            .setAttribute('POSITION', attribute('VEC3', new Float32Array(positions)))
            .setAttribute('NORMAL', attribute('VEC3', new Float32Array(normals)))
        for (const [key, accessor] of shared) primitive.setAttribute(key, accessor)
        const name = model + '-' + pose
        scene.addChild(output.createNode(name).setMesh(output.createMesh(name).addPrimitive(primitive)))
    }
}
await io.write(directory + 'pale-remains.glb', output)
