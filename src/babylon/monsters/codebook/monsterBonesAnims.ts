import { Quaternion, Scalar, Vector3 } from '@babylonjs/core'
import { MonsterModel } from '@/babylon/monsters/monsterModel'
import { KOBOLD_BOW, MonsterAATypes, MonsterCodebook } from '@/babylon/monsters/codebook/monsterCodebook'
import { MonsterTemplates } from '@/babylon/monsters/codebook/monsterTemplates'
import type { MeshAnimation } from '@/babylon/animations/animation'
import { EquipSlotModelsCb } from '@/data/items/item'

// Mark the first heavy contact in the authored clip, before the body settles.
function fall(clip: MeshAnimation, impactFrame: number, impactBone: string) {
    return Object.assign(clip, {impactFrame, impactBone})
}

export type MonsterFall = ReturnType<typeof fall>

function combatIdle(model: MonsterModel, from = 1000, to = from + 90) {
    model.combatIdleAnim = model.template.getAnimationClip('Combat Idle', from, to)
}

function skeletonSlashes(model: MonsterModel) {
    return [
        model.template.getAnimationClip('Slash 1', 625, 700),
        model.template.getAnimationClip('Slash 2', 725, 800),
    ]
}

function timePaleStrikes(model: MonsterModel) {
    for (const clip of model.attackAnims) {
        clip.meleeImpactOffset = 42
        clip.blendInFrames = 10
    }
}

export const MonsterBonesAnims = {

    setPaleSoldierWeapon(model: MonsterModel, weaponId?: number) {
        const template = model.template
        const greatsword = weaponId === EquipSlotModelsCb.PALE_GREATSWORD.modelId
        model.weaponIdleAnim = greatsword ? template.getAnimationClip('Greatsword Idle', 920, 995) : undefined
        model.walkAnim = greatsword ? template.getAnimationClip('Greatsword Walk', 1300, 1449)
            : template.getAnimationClip('Walk', 76, 225)
        combatIdle(model, greatsword ? 1200 : 1000)
        if (greatsword) {
            model.attackAnims = [
                template.getAnimationClip('Greatsword Slash 1', 226, 301),
                template.getAnimationClip('Greatsword Slash 2', 326, 401),
            ]
        } else if (weaponId === EquipSlotModelsCb.PALE_SPEAR.modelId) {
            model.attackAnims = [template.getAnimationClip('Spear Thrust', 825, 900)]
        } else {
            model.attackAnims = skeletonSlashes(model)
        }
        timePaleStrikes(model)
    },

    initSkeleton(model: MonsterModel) {
        model.chestBone = model.skeleton.bones.find(b => b.id === "Bone")!
        model.headBone = model.skeleton.bones.find(b => b.id === "Bone.001")!
        // On the new skeleton models, Bone.008 is on the character's right in the game scene.
        model.lhandBone = model.skeleton.bones.find(b => b.id === "Bone.009")!
        model.rhandBone = model.skeleton.bones.find(b => b.id === "Bone.008")!
        model.lhandNode.attachToBone(model.lhandBone, model.mesh)

        const template = model.template
        model.idleAnim = template.getIdleClip()
        model.deadAnim = fall(template.getAnimationClip('Dead', 426, 500), 477, 'Bone')
        if (template.id === MonsterTemplates.PALE_SOLDIER.id) {
            MonsterCodebook.initEquip(model)
            return
        }
        model.walkAnim = template.getAnimationClip('Walk', 76, 225)
        const bow = model.type.bowTiming
        if (template.id !== MonsterTemplates.PALE_MAGE.id) {
            model.attackBowAnim = template.getAnimationClip('BowAim', bow?.start ?? 526, bow?.end ?? 600)
            // Finish blending before the Watcher reaches behind the shoulder.
            if (template.id === MonsterTemplates.PALE_WATCHER.id) model.attackBowAnim.blendInFrames = 7
        }
        const armed = model.type.weapon || template.id === MonsterTemplates.SKELETON_WARRIOR.id
        combatIdle(model, model.type.aaType === MonsterAATypes.RANGED_ARROW ? 1100 : armed ? 1000 : 1200)

        if (armed) {
            model.attackAnims = template.id === MonsterTemplates.PALE_WATCHER.id ? [] : skeletonSlashes(model)
            if (template.id === MonsterTemplates.PALE_MAGE.id) timePaleStrikes(model)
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
        combatIdle(model)
        model.walkAnim = groups[0]
        model.attackAnims = [groups[1], groups[2]]
        model.deadAnim = fall(groups[3], 474, 'Bone')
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
        model.deadAnim = fall(groups[3], 491, 'Bone.001')
    },

    initDeer(model: MonsterModel) {
        model.idleAnim = model.template.getIdleClip('DeerIdle')
        model.walkAnim = model.template.getAnimationClip('DeerWalk', 76, 225)
        // Huntable deer flee instead of attacking; keep the unused attack slot valid.
        model.attackAnims = [model.template.getAnimationClip('DeerAttack', 0, 75)]
        model.deadAnim = fall(model.template.getAnimationClip('DeerDead', 226, 375), 341, 'Chest')
    },

    initSheep(model: MonsterModel) {
        model.idleAnim = model.template.getIdleClip('SheepIdle')
        model.walkAnim = model.template.getAnimationClip('SheepWalk', 155, 230)
        model.deadAnim = fall(model.template.getAnimationClip('SheepDeath', 235, 310), 279, 'Body')
    },

    initWolf(model: MonsterModel) {
        const template = model.template
        model.idleAnim = template.getIdleClip()
        combatIdle(model, 600, 750)
        model.walkAnim = template.getAnimationClip('Trot', 125, 200)
        model.attackAnims = [
            template.getAnimationClip('Lunge Bite', 225, 300),
            template.getAnimationClip('Pouncing Bite', 325, 400),
        ]
        model.deadAnim = fall(template.getAnimationClip('Death', 425, 575), 518, 'Chest')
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
        }
        if (model.venomSpitAnim || model.type.attackEffect === 'frostBite') {
            model.headBone = model.skeleton.bones.find(bone => bone.name === 'Head')!
        }
        model.deadAnim = fall(model.template.getAnimationClip('Death Collapse', 300, 375), 346, 'Body')
        model.alternateDeadAnim = fall(model.template.getAnimationClip('Death Roll', 400, 475), 437, 'Body')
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
        model.deadAnim = fall(template.getAnimationClip('Death Tuck', 300, 375), 323, 'Chest')
        model.alternateDeadAnim = fall(template.getAnimationClip('Death Splay', 400, 475), 429, 'Chest')
    },

    initKobold(model: MonsterModel) {
        const { template, skeleton } = model
        const hunter = template.id === MonsterTemplates.KOBOLD_HUNTER.id
        model.headBone = skeleton.bones.find(bone => bone.name === 'Head')!
        model.chestBone = skeleton.bones.find(bone => bone.name === 'Chest')!
        model.rhandBone = skeleton.bones.find(bone => bone.name === 'Grip.R')!
        model.lhandBone = skeleton.bones.find(bone => bone.name === 'Hand.L')!
        model.idleAnim = template.getIdleClip()
        combatIdle(model, hunter ? 1100 : 1000)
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
        model.deadAnim = fall(template.getAnimationClip('Fall Back', 300, 400), 367, 'Spine')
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
        model.deadAnim = fall(template.getAnimationClip('Fall', 300, 400), 365, 'Body')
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
        model.deadAnim = fall(groups[2], 385, 'Bone.004')
    }
}
