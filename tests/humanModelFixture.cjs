const {loadTsWithStubs} = require('./loadTsWithStubs.cjs')

// Keep the runtime rig, clips and pool. Supply the body instead of loading a GLB.
function humanModelFixture(core, scene, getContainer, dependencies = {}) {
    const rig = loadTsWithStubs('src/babylon/character/humanModelRig.ts')
    const pool = loadTsWithStubs('src/babylon/character/characterModelPool.ts', {
        '@babylonjs/core': core, './humanModelRig': rig,
    })
    const material = new core.PBRMaterial('shared', scene)
    return loadTsWithStubs('src/babylon/character/characterModel.ts', {
        '@babylonjs/core': core,
        './humanModelRig': rig,
        './characterModelPool': {...pool, getContainer},
        './characterMaterial': {getCharacterBodyMaterial: () => material},
        './characterHead': {loadCharacterHead: () => null},
        './characterModelEquipment': {assignEquippedItems() {}},
        '@/babylon/scene/actorVisualPreparation': {waitForActorVisualPreparation() {}},
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {setSkeletonActive() {}}},
        ...dependencies,
    })
}

function humanEntries(core, scene) {
    const entries = new core.InstantiatedEntries()
    const root = new core.Mesh('human', scene)
    const skeleton = new core.Skeleton('humanSkeleton', 'humanSkeleton', scene)
    new core.Bone('Hand.L', skeleton, null, core.Matrix.Identity())
    new core.Bone('Hand.R', skeleton, null, core.Matrix.Identity())
    const source = new core.AnimationGroup('humanAnimation', scene)
    const animation = new core.Animation('position', 'position.x', 60, core.Animation.ANIMATIONTYPE_FLOAT)
    animation.setKeys([{frame: 0, value: 0}, {frame: 3000, value: 1}])
    source.addTargetedAnimation(animation, root)
    entries.rootNodes.push(root)
    entries.skeletons.push(skeleton)
    entries.animationGroups.push(source)
    return entries
}

module.exports = {humanModelFixture, humanEntries}
