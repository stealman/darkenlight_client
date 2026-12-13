export { prepareHumanSkeleton as preparePreviewSkeleton } from '@/babylon/character/humanModelRig'

export async function createSkeletonPreviewTarget() {
    const [{MonsterLoader}, {MonsterTemplates}, {MonsterTypes}] = await Promise.all([
        import('@/babylon/monsters/monsterLoader'),
        import('@/babylon/monsters/codebook/monsterTemplates'),
        import('@/babylon/monsters/codebook/monsterCodebook'),
    ])
    const template = MonsterTemplates.SKELETON_WARRIOR
    await MonsterLoader.loadMonsterMesh(template)
    const model = template.clone()
    const type = MonsterTypes.SKELETON_WARRIOR
    model.node.rotationQuaternion = null
    model.node.rotation.y = Math.PI
    model.animation.start(true)
    model.animation.pause()
    model.animation.goToFrame(12)
    return { node: model.node, getBoxSize: () => type.boxSize, getModelHeight: () => type.boxHeight, getBodySoundType: () => type.bodySoundType }
}
