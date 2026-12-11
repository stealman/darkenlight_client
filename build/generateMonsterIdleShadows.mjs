import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { FreeCamera, Matrix, NullEngine, Scene, SceneLoader, Vector3, VertexBuffer } from '@babylonjs/core'
import '@babylonjs/loaders/glTF/index.js'
import { NodeIO } from '@gltf-transform/core'
import { KHRDracoMeshCompression } from '@gltf-transform/extensions'
import draco from 'draco3dgltf'
import { MeshoptSimplifier } from 'meshoptimizer'

const MAX_TRIANGLES = 200
const codebook = new URL('../src/babylon/monsters/codebook/', import.meta.url)
const idleClips = JSON.parse(await readFile(new URL('monsterIdleClips.json', codebook), 'utf8'))
const { values } = parseArgs({options: {model: {type: 'string'}}})
const model = values.model?.replaceAll('\\', '/')
if (model !== undefined && !Object.hasOwn(idleClips, model)) throw new Error(`No idle clip registered for ${model}`)
const decoder = await draco.createDecoderModule()
await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions([KHRDracoMeshCompression]).registerDependencies({'draco3d.decoder': decoder})
const engine = new NullEngine()

function skinMatrix(matrices, bones, weights, vertex, matrix, influence) {
    matrix.reset()
    for (let i = vertex * 4; i < vertex * 4 + 4; i++) {
        if (weights[i] === 0) continue
        Matrix.FromFloat32ArrayToRefScaled(matrices, bones[i] * 16, weights[i], influence)
        matrix.addToSelf(influence)
    }
}

async function bakeIdleShadow(name, [firstFrame, lastFrame]) {
    const source = fileURLToPath(new URL(`../public/models/monsters/${name}`, import.meta.url))
    const document = await io.read(source)
    document.getRoot().listExtensionsUsed().find(extension => extension instanceof KHRDracoMeshCompression)?.dispose()

    const scene = new Scene(engine)
    try {
        const glb = await io.writeBinary(document)
        const container = await SceneLoader.LoadAssetContainerAsync('', glb, scene, undefined, '.glb')
        container.addAllToScene()
        scene.activeCamera = new FreeCamera('bake-camera', new Vector3(1, 1, 2), scene)
        const mesh = container.meshes.find(mesh => mesh.skeleton && mesh.getTotalIndices() > 0)
        if (mesh.numBoneInfluencers > 4) throw new Error(`Unexpected bone influence count for ${name}`)
        const animation = container.animationGroups[0]
        animation.start(true)
        animation.pause()
        const samplePose = frame => {
            animation.goToFrame(frame)
            scene.render()
            if (mesh.morphTargetManager?.numInfluencers > 0) throw new Error(`Idle morphs need a shadow bake for ${name}`)
            mesh.skeleton.prepare(true)
            return mesh.skeleton.getTransformMatrices(mesh)
        }
        const firstPose = samplePose(firstFrame)

        // Weld texture seams before simplifying the posed vertices in body-local space.
        const positions = Float32Array.from(mesh.getPositionData(true, true), value => Math.round(value * 1e5) / 1e5)
        const welded = MeshoptSimplifier.generatePositionRemap(positions, 3)
        let indices = Uint32Array.from(mesh.getIndices(), index => welded[index])
        // Simplify in the visible pose, then restore bind-space positions for skinning.
        let indexCount = indices.length
        if (indexCount > MAX_TRIANGLES * 3) {
            [indexCount] = MeshoptSimplifier.simplifyWithUpdate(
                indices, positions, 3, new Float32Array(0), 0, [], null, MAX_TRIANGLES * 3, 0.1, ['Permissive'],
            )
        }
        if (indexCount > MAX_TRIANGLES * 3) {
            [indices] = MeshoptSimplifier.simplifySloppy(indices.subarray(0, indexCount), positions, 3, null, MAX_TRIANGLES * 3, 0.2)
            indexCount = indices.length
        }
        const triangles = new Set()
        const distinctIndices = []
        for (let i = 0; i < indexCount; i += 3) {
            const [a, b, c] = indices.subarray(i, i + 3)
            const key = [a, b, c].sort((a, b) => a - b).join(',')
            if (a === b || a === c || b === c || triangles.has(key)) continue
            triangles.add(key)
            distinctIndices.push(a, b, c)
        }
        const simplified = Uint32Array.from(distinctIndices)
        if (!simplified.length || simplified.length > MAX_TRIANGLES * 3) throw new Error(`Unexpected triangle count for ${name}`)

        const [remap, vertexCount] = MeshoptSimplifier.compactMesh(simplified)
        const referencePositions = new Array(vertexCount * 3)
        const bindPositions = new Array(vertexCount * 3)
        const bones = new Array(vertexCount * 4)
        const weights = new Array(vertexCount * 4)
        const sourceBones = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)
        const sourceWeights = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind)
        const matrix = new Matrix(), influence = new Matrix(), point = new Vector3()
        remap.forEach((newIndex, oldIndex) => {
            if (newIndex >= vertexCount) return
            const oldOffset = oldIndex * 3, newOffset = newIndex * 3
            for (let axis = 0; axis < 3; axis++) {
                referencePositions[newOffset + axis] = Math.round(positions[oldOffset + axis] * 1e5) / 1e5
            }
            const sourceJoint = oldIndex * 4
            const totalWeight = sourceWeights[sourceJoint] + sourceWeights[sourceJoint + 1]
                + sourceWeights[sourceJoint + 2] + sourceWeights[sourceJoint + 3]
            if (!(totalWeight > 0)) throw new Error(`Unweighted shadow vertex for ${name}`)
            for (let influenceIndex = 0; influenceIndex < 4; influenceIndex++) {
                bones[newIndex * 4 + influenceIndex] = sourceBones[sourceJoint + influenceIndex]
                const normalizedWeight = sourceWeights[sourceJoint + influenceIndex] / totalWeight
                weights[newIndex * 4 + influenceIndex] = Math.round(normalizedWeight * 1e7) / 1e7
            }
            skinMatrix(firstPose, bones, weights, newIndex, matrix, influence)
            matrix.invert()
            Vector3.TransformCoordinatesFromFloatsToRef(...referencePositions.slice(newOffset, newOffset + 3), matrix, point)
            point.toArray(bindPositions, newOffset)
        })

        // One conservative local bound covers the loop, so uploads never expand instance bounds.
        const minimum = new Vector3(Infinity, Infinity, Infinity)
        const maximum = new Vector3(-Infinity, -Infinity, -Infinity)
        for (let offset = 0; offset < lastFrame - firstFrame + 4; offset += 4) {
            const pose = samplePose(Math.min(firstFrame + offset, lastFrame))
            for (let vertex = 0; vertex < vertexCount; vertex++) {
                skinMatrix(pose, bones, weights, vertex, matrix, influence)
                const offset = vertex * 3
                Vector3.TransformCoordinatesFromFloatsToRef(bindPositions[offset], bindPositions[offset + 1], bindPositions[offset + 2], matrix, point)
                minimum.minimizeInPlace(point)
                maximum.maximizeInPlace(point)
            }
        }
        return {
            positions: referencePositions,
            indices: Array.from(simplified),
            bindPositions: bindPositions.map(value => Math.round(value * 1e5) / 1e5),
            bones,
            weights,
            minimum: minimum.asArray().map(value => Math.floor((value - 0.02) * 1e5) / 1e5),
            maximum: maximum.asArray().map(value => Math.ceil((value + 0.02) * 1e5) / 1e5),
        }
    } finally {
        scene.dispose()
    }
}

try {
    const output = new URL('monsterIdleShadowGeometry.json', codebook)
    const shadows = model === undefined ? {} : JSON.parse(await readFile(output, 'utf8'))
    const clips = model === undefined ? Object.entries(idleClips) : [[model, idleClips[model]]]
    for (const [name, clip] of clips) {
        const proxy = await bakeIdleShadow(name, clip)
        shadows[name] = proxy
        console.log(`${name}: ${proxy.indices.length / 3} shadow triangles`)
    }
    const entries = Object.entries(shadows).map(([name, proxy]) => `  ${JSON.stringify(name)}: ${JSON.stringify(proxy)}`)
    await writeFile(output, `{\n${entries.join(',\n')}\n}\n`)
} finally {
    engine.dispose()
}
