import { Quaternion, Scalar, Vector3 } from '@babylonjs/core'
import { MonsterModel } from '@/babylon/monsters/monsterModel'
import { KOBOLD_BOW, MonsterCodebook } from '@/babylon/monsters/codebook/monsterCodebook'
import { MonsterTemplates } from '@/babylon/monsters/codebook/monsterTemplates'

export const MonsterBonesAnims = {

    initSkeleton(model: MonsterModel) {
        model.chestBone = model.skeleton.bones.find(b => b.id === "Bone")!
        model.headBone = model.skeleton.bones.find(b => b.id === "Bone.001")!
        // On the new skeleton models, Bone.008 is on the character's right in the game scene.
        model.lhandBone = model.skeleton.bones.find(b => b.id === "Bone.009")!
        model.rhandBone = model.skeleton.bones.find(b => b.id === "Bone.008")!
        model.lhandNode.attachToBone(model.lhandBone, model.mesh)

        const template = model.template
        model.idleAnim = template.getIdleClip()
        model.walkAnim = template.getAnimationClip('Walk', 76, 225)
        model.deadAnim = template.getAnimationClip('Dead', 426, 500)
        model.attackBowAnim = template.getAnimationClip('BowAim', 526, 600)

        if (model.type.weapon || template.id === MonsterTemplates.SKELETON_WARRIOR.id) {
            model.attackAnims = [
                template.getAnimationClip('Slash 1', 625, 700),
                template.getAnimationClip('Slash 2', 725, 800),
            ]
        } else {
            model.attackAnims = [
                template.getAnimationClip('Attack 1', 226, 300),
                template.getAnimationClip('Attack 2', 326, 400),
            ]
        }
        MonsterCodebook.initEquip(model)
    },

    initZombie(model: MonsterModel) {
        const animations = [
            { name: 'Walk', startFrame: 76, endFrame: 225 },
            { name: 'Attack', startFrame: 226, endFrame: 300 },
            { name: 'AttackSlash', startFrame: 326, endFrame: 400 },
            { name: 'Dead', startFrame: 426, endFrame: 500 },
        ]

        const groups = animations.map(({ name, startFrame, endFrame }) => {
            return model.template.getAnimationClip(name, startFrame, endFrame)
        });

        model.idleAnim = model.template.getIdleClip()
        model.walkAnim = groups[0]
        model.attackAnims = [groups[1], groups[2]]
        model.deadAnim = groups[3]
    },

    initWight(model: MonsterModel) {
        const animations = [
            { name: 'Walk', startFrame: 76, endFrame: 225 },
            { name: 'Attack1', startFrame: 226, endFrame: 300 },
            { name: 'Attack2', startFrame: 326, endFrame: 400 },
            { name: 'Dead', startFrame: 426, endFrame: 500 },
        ]

        const groups = animations.map(({ name, startFrame, endFrame }) => {
            return model.template.getAnimationClip(name, startFrame, endFrame)
        })

        model.idleAnim = model.template.getIdleClip()
        model.walkAnim = groups[0]
        model.attackAnims = [groups[1], groups[2]]
        model.deadAnim = groups[3]
    },

    initDeer(model: MonsterModel) {
        model.idleAnim = model.template.getIdleClip('DeerIdle')
        model.walkAnim = model.template.getAnimationClip('DeerWalk', 76, 225)
        // Huntable deer flee instead of attacking; keep the unused attack slot valid.
        model.attackAnims = [model.template.getAnimationClip('DeerAttack', 0, 75)]
        model.deadAnim = model.template.getAnimationClip('DeerDead', 226, 375)
    },

    initSheep(model: MonsterModel) {
        model.idleAnim = model.template.getIdleClip('SheepIdle')
        model.walkAnim = model.template.getAnimationClip('SheepWalk', 155, 230)
        model.deadAnim = model.template.getAnimationClip('SheepDeath', 235, 310)
    },

    initWolf(model: MonsterModel) {
        const template = model.template
        model.idleAnim = template.getIdleClip()
        model.walkAnim = template.getAnimationClip('Trot', 125, 200)
        model.attackAnims = [
            template.getAnimationClip('Lunge Bite', 225, 300),
            template.getAnimationClip('Pouncing Bite', 325, 400),
        ]
        model.deadAnim = template.getAnimationClip('Death', 425, 575)
    },

    initGreatSpider(model: MonsterModel) {
        // The spider faces +Z, while the standard monster yaw assumes +X.
        model.modelYAngleOffset = 3 * Math.PI / 4
        model.idleAnim = model.template.getIdleClip()
        model.walkAnim = model.template.getAnimationClip('Walk', 0, 75)
        model.attackAnims = [
            model.template.getAnimationClip('Ground Lunge', 100, 175),
            model.template.getAnimationClip('Rear Strike', 200, 275),
        ]
        if (model.template.id === MonsterTemplates.VENOMOUS_SPIDER.id) {
            const rearStrike = model.attackAnims[1]
            model.venomSpitAnim = model.template.getAnimationClip('Venom Spit', rearStrike.fromFrame, rearStrike.toFrame)
            model.headBone = model.skeleton.bones.find(bone => bone.name === 'Head')!
        }
        model.deadAnim = model.template.getAnimationClip('Death Collapse', 300, 375)
        model.alternateDeadAnim = model.template.getAnimationClip('Death Roll', 400, 475)
    },

    initRat(model: MonsterModel) {
        const template = model.template
        const breathesFire = model.type.attackEffect === 'fireBreath'
        if (breathesFire) {
            model.headBone = model.skeleton.bones.find(bone => bone.name === 'Head')!
            model.jawBone = model.skeleton.bones.find(bone => bone.name === 'Jaw')
        }
        const head = model.headBone?.getTransformNode()
        const attackClip = (name: string, from: number, to: number, lift: number) =>
            template.getAnimationClip(name, from, to, head ? animation => {
                const headTrack = animation.targetedAnimations.find(track =>
                    track.target === head && track.animation.targetProperty === 'rotationQuaternion',
                )
                if (!headTrack) return
                const rotation = headTrack.animation = headTrack.animation.clone()
                rotation.setKeys(rotation.getKeys().map(key => {
                    if (key.frame <= from || key.frame >= to) return key
                    const progress = (key.frame - from) / (to - from)
                    // Lift into the exhale, then ease back into the authored recovery.
                    const amount = Scalar.SmoothStep(0, 1, (progress - 0.10) / 0.21)
                        * Scalar.SmoothStep(0, 1, (0.80 - progress) / 0.27)
                    const pitch = Quaternion.RotationAxis(Vector3.RightReadOnly, -lift * amount)
                    return { ...key, value: (key.value as Quaternion).multiply(pitch) }
                }))
            } : undefined)
        model.idleAnim = template.getIdleClip()
        model.walkAnim = template.getAnimationClip('Walk', 0, 75)
        model.attackAnims = [
            attackClip('Lunging Bite', 100, 175, Math.PI / 12),
            attackClip('Rear and Rake', 200, 275, Math.PI / 18),
        ]
        model.deadAnim = template.getAnimationClip('Death Tuck', 300, 375)
        model.alternateDeadAnim = template.getAnimationClip('Death Splay', 400, 475)
    },

    initKobold(model: MonsterModel) {
        const { template, skeleton } = model
        const hunter = template.id === MonsterTemplates.KOBOLD_HUNTER.id
        model.headBone = skeleton.bones.find(bone => bone.name === 'Head')!
        model.chestBone = skeleton.bones.find(bone => bone.name === 'Chest')!
        model.rhandBone = skeleton.bones.find(bone => bone.name === 'Grip.R')!
        model.lhandBone = skeleton.bones.find(bone => bone.name === 'Hand.L')!
        model.idleAnim = template.getIdleClip()
        model.walkAnim = template.getAnimationClip('Walk', 0, 75)
        if (hunter) {
            model.bowRhandBone = skeleton.bones.find(bone => bone.name === 'BowGrip.R')!
            const arrow = skeleton.bones.find(bone => bone.name === 'ArrowGrip.L')!
            model.lhandNode.parent = arrow.getTransformNode()
            model.attackBowAnim = template.getAnimationClip('Bow', KOBOLD_BOW.start, KOBOLD_BOW.end)
        } else {
            model.attackAnims = [
                template.getAnimationClip('Slash 1', 100, 175),
                template.getAnimationClip('Slash 2', 200, 275),
            ]
            if (template.id === MonsterTemplates.KOBOLD.id) {
                model.spearAttackAnims = [
                    template.getAnimationClip('Spear Thrust', 675, 750),
                    template.getAnimationClip('High Spear Thrust', 775, 850),
                ]
            }
        }
        model.deadAnim = template.getAnimationClip('Fall Back', 300, 400)
        MonsterCodebook.initEquip(model)
    },

    initBat(model: MonsterModel) {
        const template = model.template
        if (model.type.attackEffect === 'batLightning') {
            model.chestBone = model.skeleton.bones.find(bone => bone.name === 'Chest')!
        }
        model.idleAnim = template.getIdleClip('Hover')
        model.walkAnim = template.getAnimationClip('Flight', 0, 75)
        model.attackAnims = [
            template.getAnimationClip('Diving Bite', 100, 175),
            template.getAnimationClip('Talon Strike', 200, 275),
        ]
        model.deadAnim = template.getAnimationClip('Fall', 300, 400)
    },

    initCat(model: MonsterModel) {
        const animations = [
            { name: "Walk", startFrame: 76, endFrame: 225 },
            { name: "Attack", startFrame: 226, endFrame: 300 },
            { name: "Dead", startFrame: 326, endFrame: 400 },
        ]

        const groups = animations.map(({ name, startFrame, endFrame }) => {
            return model.template.getAnimationClip(name, startFrame, endFrame)
        });

        model.idleAnim = model.template.getIdleClip()
        model.walkAnim = groups[0]
        model.attackAnims = [groups[1]]
        model.deadAnim = groups[2]
    }
}
