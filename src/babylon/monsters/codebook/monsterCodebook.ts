import { MonsterCatalog } from '@/data/monsterCatalog'
import { MonsterModel } from '@/babylon/monsters/monsterModel'
import { MonsterBonesAnims } from '@/babylon/monsters/codebook/monsterBonesAnims'
import { type MonsterTemplate, MonsterTemplates, PALE_SIZE } from '@/babylon/monsters/codebook/monsterTemplates'
import { BabylonUtils } from '@/babylon/utils'
import { Matrix, Vector3 } from '@babylonjs/core'
import { HUMAN_MODEL_SCALE } from '@/babylon/character/humanModelRig'
import { Utils} from '@/utils/utils'
import { BodySoundTypes, MonsterAttackSoundTypes, MonsterSoundTypes, WeaponSoundTypes } from '@/babylon/audio/combatSoundTypes'
import { EquipSlotModelsCb } from '@/data/items/item'
import type { WeaponTrailProfile } from '@/babylon/item/equipManager'
import type { MonsterAttackEffectKind } from '@/babylon/gfx/monsterAttackEffect'
import type { DamageElement, WeaponElementalDamage } from '@game/game/mechanics/constants'
import { ELEMENT_REFERENCE } from '@/data/items/weaponEffect'

export const KOBOLD_BOW = { start: 575, grab: 594, release: 635, end: 650, arrowScale: 0.25 } as const
export const PALE_BOW = {
    start: 526, grab: 551, release: 572, end: 600,
    arrowScale: 0.15 * PALE_SIZE, lengthScale: 0.49 * PALE_SIZE,
} as const

export const MonsterCodebook = {

    getMonsterTypeById(id: number): MonsterType {
        return Object.values(MonsterTypes).find((monsterType: MonsterType) => monsterType.id === id)!
    },

    usesKoboldRig(templateId: number) {
        return templateId === MonsterTemplates.KOBOLD.id || templateId === MonsterTemplates.KOBOLD_HUNTER.id
            || templateId === MonsterTemplates.KOBOLD_PACK_LEADER.id
    },

    initializeEquipAndAnimations(model: MonsterModel) {
        const templateId = model.type.templateId
        if (model.template.assetFolder === 'skeletons') {
            MonsterBonesAnims.initSkeleton(model)
        }
        if (this.usesKoboldRig(templateId)) {
            MonsterBonesAnims.initKobold(model)
        }

        // Zombie templates
        if ([11, 12, 13].includes(model.type.templateId)) {
            MonsterBonesAnims.initZombie(model)
        }

        if (model.template.assetFolder === 'wights') {
            MonsterBonesAnims.initWight(model)
        }

        // TemplateId 1001 is a cat type
        if (model.type.templateId === 1001) {
            MonsterBonesAnims.initCat(model)
        }

        if ([1101, 1102].includes(model.type.templateId)) {
            MonsterBonesAnims.initDeer(model)
        }
        if (model.type.templateId === 1201) {
            MonsterBonesAnims.initSheep(model)
        }
        if (model.template.meshName === MonsterTemplates.GREAT_SPIDER.meshName) {
            MonsterBonesAnims.initGreatSpider(model)
        }
        if (model.template.meshName === MonsterTemplates.GIANT_RAT.meshName) {
            MonsterBonesAnims.initRat(model)
        }
        if (model.template.meshName === MonsterTemplates.GREAT_BAT.meshName) {
            MonsterBonesAnims.initBat(model)
        }
        if (model.template.meshName === MonsterTemplates.GRAY_WOLF.meshName) {
            MonsterBonesAnims.initWolf(model)
        }
    },

    initEquip(model: MonsterModel) {
        const mobType = model.type

        if (mobType.weapon) {
            const {weaponModelId} = model.parent
            const weapon = mobType.weapon
            const id = weaponModelId !== undefined && weapon.ids.includes(weaponModelId) ? weaponModelId : weapon.ids[0]
            this.equipWeapon(model, id, weapon)
        }

        if (mobType.shield) {
            model.assignShield(mobType.shield.getRandomId(), mobType.shield.mat, mobType.shield.scale, mobType.shield.rotation, mobType.shield.position)
        }

        if (mobType.armor) {
            model.assignChest(mobType.armor.getRandomId(), mobType.armor.mat, mobType.armor.scale, mobType.armor.rotation, mobType.armor.position)
        }

        if (mobType.helmet) {
            model.assignHelmet(mobType.helmet.getRandomId(), mobType.helmet.mat, mobType.helmet.scale, mobType.helmet.rotation, mobType.helmet.position)
        }
    },

    equipWeapon(model: MonsterModel, id: number, defaults: MonsterEquipData | null) {
        if (model.type.templateId === MonsterTemplates.PALE_SOLDIER.id) MonsterBonesAnims.setPaleSoldierWeapon(model, id)
        const hasSpecificGrip = defaults?.ids.length === 1 && defaults.ids[0] === id
        const grip = !hasSpecificGrip && this.usesKoboldRig(model.type.templateId) ? KOBOLD_PRIMITIVE_MELEE_GRIPS.get(id) : undefined
        const rotation = grip ? grip.rotation ?? null : defaults?.rotation ?? null
        model.assignRhand(id, defaults?.mat ?? 0, defaults?.scale, rotation, grip?.position ?? defaults?.position ?? null)
    },
}

export class MonsterType {
    readonly bowTiming?: {start: number, grab: number, release: number, end: number, arrowScale: number, lengthScale?: number}

    id: number
    group: MonsterGroup
    templateId: number
    get name(): string {
        return MonsterCatalog.getName(this.id)
    }
    boxSize: number
    boxHeight: number = 2
    walkAnimSpeed: number = 4
    deathAnimSpeed: number
    weapon: MonsterEquipData | null
    armor:MonsterEquipData | null
    helmet: MonsterEquipData | null

    weaponSoundType: string
    bodySoundType: string
    parrySoundType: string | null
    monsterSoundType: string = ''
    attackSoundType: string | null
    attackSoundProgress: number
    attackEffect?: MonsterAttackEffectKind

    aaType: string = MonsterAATypes.MELEE

    constructor(id: number, group: MonsterGroup, templateId: number, boxSize: number, boxHeight: number, walkAnimSpeed: number, weapon: MonsterEquipData | null, helmet: MonsterEquipData | null, armor: MonsterEquipData | null,
                weaponSoundType: string, bodySoundType: string, parrySoundType: string | null, monsterSoundType: string, aaType: string | null, deathAnimSpeed: number = 2.5, attackSoundType: string | null = null, attackSoundProgress: number = 0.5,
                public shield?: MonsterEquipData) {
        this.id = id
        this.group = group
        this.templateId = templateId
        if (templateId === MonsterTemplates.PALE_WATCHER.id) this.bowTiming = PALE_BOW
        if (templateId === MonsterTemplates.KOBOLD_HUNTER.id) this.bowTiming = KOBOLD_BOW
        this.boxSize = boxSize
        this.walkAnimSpeed = walkAnimSpeed
        this.deathAnimSpeed = deathAnimSpeed
        this.boxHeight = boxHeight
        this.weapon = weapon
        this.armor = armor
        this.helmet = helmet
        this.weaponSoundType = weaponSoundType || WeaponSoundTypes.BONE
        this.bodySoundType = bodySoundType || BodySoundTypes.HARD
        this.parrySoundType = parrySoundType
        this.monsterSoundType = monsterSoundType
        this.attackSoundType = attackSoundType
        this.attackSoundProgress = Math.max(0, Math.min(1, attackSoundProgress))
        if (aaType) {
            this.aaType = aaType
        }
    }
}

export class MonsterEquipData {
    elementalEffect?: WeaponElementalDamage
    elementOnlyInCombat = false
    ids: Array<number>
    scale: Vector3
    rotation: Vector3 | null
    position: Vector3 | null
    mat: number

    constructor(ids: Array<number>, scale: number | Vector3 | null, rotation: Vector3 | null, position: Vector3 | null,
                mat: number, readonly trail?: WeaponTrailProfile) {
        this.ids = ids
        this.scale = scale ? (typeof scale === 'number' ? BabylonUtils.getSymVector(scale) : scale) : Vector3.One()
        this.position = position
        this.rotation = rotation
        this.mat = mat
    }

    // Visual strength only. The simulation owns the weapon's actual damage.
    withElement(element: DamageElement, {percent = ELEMENT_REFERENCE, combatOnly = false}: {percent?: number, combatOnly?: boolean} = {}) {
        this.elementalEffect = {element, percent}
        this.elementOnlyInCombat = combatOnly
        return this
    }

    getRandomId(): number {
        return this.ids[Utils.rollDice(this.ids.length, true)]
    }
}

export class MonsterGroup {
    id: number
    name: string
    footsteps: boolean

    constructor(id: number, name: string, footsteps: boolean = false) {
        this.id = id
        this.name = name
        this.footsteps = footsteps
    }

    getAllTypes(): MonsterType[] {
        return Object.values(MonsterTypes).filter(type => type.group.id === this.id)
    }
}

export const MonsterGroups = {
    SKELETON_MELEE: new MonsterGroup(1, 'Skeleton_Melee'),
    SKELETON_RANGED: new MonsterGroup(2, 'Skeleton_Ranged'),
    PALE: new MonsterGroup(3, 'Pale'),
    ZOMBIE: new MonsterGroup(30, 'Zombie'),
    WIGHTS: new MonsterGroup(40, 'Wights'),
    KOBOLDS: new MonsterGroup(50, 'Kobolds'),
    KOBOLDS_2: new MonsterGroup(51, 'Kobolds_2'),
    GREAT_SPIDERS: new MonsterGroup(60, 'Great Spiders'),
    GIANT_RATS: new MonsterGroup(61, 'Giant Rats'),
    BATS: new MonsterGroup(62, 'Bats'),
    WOLVES: new MonsterGroup(63, 'Wolves', true),
    WINTER_SPIDERS: new MonsterGroup(64, 'Winter Spiders'),
    CAT: new MonsterGroup(1000, 'Cat'),
    DEERS: new MonsterGroup(1100, 'Deers', true),
    SHEEPS: new MonsterGroup(1200, 'Sheeps'),

    getAsArray(): MonsterGroup[] {
        return Object.values(this).filter((value): value is MonsterGroup => value instanceof MonsterGroup)
    },

    getById(id: number): MonsterGroup | null {
        return this.getAsArray().find(group => group.id === id) ?? null
    }
}

export const MonsterAATypes = {
    MELEE: 'MELEE',
    RANGED_ARROW: 'RANGED_ARROW',
}

const SKELETON_SWORD_TRAIL: WeaponTrailProfile = {radius: 0.045, samples: 16, fadeDuration: 110}
const koboldTrailScale = Vector3.One()
Matrix.Scaling(...HUMAN_MODEL_SCALE).decompose(koboldTrailScale)
const KOBOLD_WEAPON_TRAIL: WeaponTrailProfile = {emitterScale: koboldTrailScale, compact: false}
const KOBOLD_PRIMITIVE_MELEE_GRIPS = new Map<number, {position: Vector3, rotation?: Vector3}>([
    [EquipSlotModelsCb.PRIMITIVE_AXE.modelId, {position: new Vector3(-0.01, 0, 0.05)}],
    [EquipSlotModelsCb.PRIMITIVE_MACE.modelId, {position: new Vector3(-0.01, 0.01, 0)}],
    [EquipSlotModelsCb.PRIMITIVE_SWORD.modelId, {position: new Vector3(0, -0.01, 0)}],
    [EquipSlotModelsCb.PRIMITIVE_SPEAR.modelId, {position: new Vector3(-0.02, 0.17, 0.03), rotation: new Vector3(0.26, 0.17, 0.17)}],
])
const SLOW_DEATH_ANIM_SPEED = 1.4

function createSpiderType(id: number, templateId: number, boxSize: number, boxHeight: number, walkAnimSpeed: number,
                          group = MonsterGroups.GREAT_SPIDERS, attackEffect?: MonsterAttackEffectKind) {
    const type = new MonsterType(
        id,
        group,
        templateId,
        boxSize,
        boxHeight,
        walkAnimSpeed,
        null,
        null,
        null,
        WeaponSoundTypes.BONE,
        BodySoundTypes.HARD,
        null,
        MonsterSoundTypes.SPIDER,
        null,
        0.7,
        MonsterAttackSoundTypes.SPIDER,
    )
    type.attackEffect = attackEffect
    return type
}

function createRatType(id: number, templateId: number, attackEffect?: MonsterAttackEffectKind) {
    const type = new MonsterType(id, MonsterGroups.GIANT_RATS, templateId, 0.6, 0.65, 2.4,
        null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.HARD, null, MonsterSoundTypes.RAT, null, 0.7, MonsterAttackSoundTypes.RAT)
    type.attackEffect = attackEffect
    return type
}

function createBatType(id: number, templateId: number, attackEffect?: MonsterAttackEffectKind) {
    const type = new MonsterType(id, MonsterGroups.BATS, templateId, 0.6, 1.7, 2.4,
        null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.HARD, null, MonsterSoundTypes.RAT, null, 1, MonsterAttackSoundTypes.RAT)
    type.attackEffect = attackEffect
    return type
}

function createWolfType(id: number, template: MonsterTemplate) {
    const size = template.scale.y / MonsterTemplates.GRAY_WOLF.scale.y
    return new MonsterType(id, MonsterGroups.WOLVES, template.id, 0.5 * size, 1.15 * size, 2.4 / size,
        null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.SOFT, null, MonsterSoundTypes.WOLF, null, 2.5, MonsterAttackSoundTypes.WOLF)
}

function createArmedSkeleton(id: number, template: MonsterTemplate, weapon: MonsterEquipData,
                             group = MonsterGroups.SKELETON_MELEE, sound = WeaponSoundTypes.SWORD, shield?: MonsterEquipData) {
    const ranged = group === MonsterGroups.SKELETON_RANGED || template === MonsterTemplates.PALE_WATCHER
    const bodySound = template === MonsterTemplates.PALE_MAGE ? BodySoundTypes.SOFT
        : group === MonsterGroups.PALE ? BodySoundTypes.METAL : BodySoundTypes.HARD
    const height = group === MonsterGroups.PALE ? 1.8 * PALE_SIZE : 1.8
    return new MonsterType(id, group, template.id,
        0.6, height, 3, weapon, null, null, sound, bodySound, sound, MonsterSoundTypes.SKELETON,
        ranged ? MonsterAATypes.RANGED_ARROW : null, SLOW_DEATH_ANIM_SPEED, null, .5, shield)
}

function createPaleSoldier(id: number, weaponId: number) {
    const shield = weaponId === EquipSlotModelsCb.PALE_GREATSWORD.modelId ? undefined
        : new MonsterEquipData([EquipSlotModelsCb.PALE_SHIELD.modelId], PALE_SIZE, null, null, 0)
    return createArmedSkeleton(id, MonsterTemplates.PALE_SOLDIER,
        new MonsterEquipData([weaponId], PALE_SIZE, null, null, 0, SKELETON_SWORD_TRAIL),
        MonsterGroups.PALE, WeaponSoundTypes.SWORD, shield)
}

export const MonsterTypes = {
    // SKELETON MELEE
    SKELETON: new MonsterType(
        1,
        MonsterGroups.SKELETON_MELEE,
        MonsterTemplates.SKELETON.id,
        0.6,
        1.8,
        3,
        null,
        null,
        null,
        WeaponSoundTypes.BONE,
        BodySoundTypes.HARD,
        null,
        MonsterSoundTypes.SKELETON,
        null,
        SLOW_DEATH_ANIM_SPEED,
    ),

    SKELETON_FIGHTER: createArmedSkeleton(2, MonsterTemplates.SKELETON,
        new MonsterEquipData([EquipSlotModelsCb.LONGSWORD.modelId], 0.8, null, new Vector3(-0.01, -0.08, 0), 0, SKELETON_SWORD_TRAIL)),
    SKELETON_WARRIOR: createArmedSkeleton(3, MonsterTemplates.SKELETON_WARRIOR,
        new MonsterEquipData([EquipSlotModelsCb.LONGSWORD.modelId], 0.8, null, new Vector3(-0.02, -0.08, 0.02), 0, SKELETON_SWORD_TRAIL)),
    PALE_SOLDIER: createPaleSoldier(4, EquipSlotModelsCb.PALE_SWORD.modelId),
    PALE_MAGE: createArmedSkeleton(5, MonsterTemplates.PALE_MAGE,
        new MonsterEquipData([EquipSlotModelsCb.PALE_CRYSTAL_STAFF.modelId, EquipSlotModelsCb.PALE_LANTERN_STAFF.modelId], PALE_SIZE, null, null, 0)
            .withElement('water'),
        MonsterGroups.PALE, WeaponSoundTypes.BONE),
    PALE_AXEMAN: createPaleSoldier(6, EquipSlotModelsCb.PALE_AXE.modelId),
    PALE_SPEARMAN: createPaleSoldier(7, EquipSlotModelsCb.PALE_SPEAR.modelId),
    PALE_GREATSWORDSMAN: createPaleSoldier(8, EquipSlotModelsCb.PALE_GREATSWORD.modelId),

    // SKELETON RANGED
    SKELETON_ARCHER: createArmedSkeleton(20, MonsterTemplates.SKELETON,
        new MonsterEquipData([EquipSlotModelsCb.HUNTINGBOW.modelId], 0.8, new Vector3(0, -0.15, 0), new Vector3(0, 0.02, -0.05), 0),
        MonsterGroups.SKELETON_RANGED),
    PALE_WATCHER: createArmedSkeleton(21, MonsterTemplates.PALE_WATCHER,
        new MonsterEquipData([EquipSlotModelsCb.PALE_RECURVE.modelId, EquipSlotModelsCb.PALE_LONGBOW.modelId], PALE_SIZE, null, null, 0)
            .withElement('water', {combatOnly: true}),
        MonsterGroups.PALE),

    // ZOMBIE
    ZOMBIE_ROTTEN: new MonsterType(50, MonsterGroups.ZOMBIE, 11, 0.6, 1.8, 2.2, null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.HARD, null, MonsterSoundTypes.ZOMBIE, null, SLOW_DEATH_ANIM_SPEED),
    ZOMBIE: new MonsterType(51, MonsterGroups.ZOMBIE, 12, 0.6, 1.8, 2.2, null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.HARD, null, MonsterSoundTypes.ZOMBIE, null, SLOW_DEATH_ANIM_SPEED),
    ZOMBIE_MUTANT: new MonsterType(52, MonsterGroups.ZOMBIE, 13, 0.7, 2, 2, null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.HARD, null, MonsterSoundTypes.ZOMBIE, null, SLOW_DEATH_ANIM_SPEED),

    // WIGHTS
    WIGHT: new MonsterType(
        60,
        MonsterGroups.WIGHTS,
        31,
        0.6,
        2.8,
        2.2,
        null,
        null,
        null,
        WeaponSoundTypes.BONE,
        BodySoundTypes.HARD,
        null,
        MonsterSoundTypes.WRAITH,
        null,
        1.25,
        MonsterAttackSoundTypes.WRAITH,
        0.5,
    ),
    WRAITH: new MonsterType(
        61,
        MonsterGroups.WIGHTS,
        32,
        0.6,
        2.8,
        2.2,
        null,
        null,
        null,
        WeaponSoundTypes.BONE,
        BodySoundTypes.HARD,
        null,
        MonsterSoundTypes.WRAITH,
        null,
        1.25,
        MonsterAttackSoundTypes.WRAITH,
        0.5,
    ),
    WRAITH_LORD: new MonsterType(
        62,
        MonsterGroups.WIGHTS,
        33,
        0.6,
        2.8,
        2.2,
        null,
        null,
        null,
        WeaponSoundTypes.BONE,
        BodySoundTypes.HARD,
        null,
        MonsterSoundTypes.WRAITH,
        null,
        1.25,
        MonsterAttackSoundTypes.WRAITH,
        0.5,
    ),

    KOBOLD: new MonsterType(
        70,
        MonsterGroups.KOBOLDS,
        MonsterTemplates.KOBOLD.id,
        0.6,
        1.8,
        2.1,
        new MonsterEquipData([
            EquipSlotModelsCb.PRIMITIVE_AXE.modelId,
            EquipSlotModelsCb.PRIMITIVE_SPEAR.modelId,
            EquipSlotModelsCb.PRIMITIVE_MACE.modelId,
        ], 0.49, Vector3.Zero(), new Vector3(0, -0.02, 0), 0, KOBOLD_WEAPON_TRAIL),
        null,
        null,
        WeaponSoundTypes.BONE,
        BodySoundTypes.HARD,
        null,
        MonsterSoundTypes.KOBOLD,
        null,
    ),

    KOBOLD_HUNTER: new MonsterType(
        71,
        MonsterGroups.KOBOLDS,
        MonsterTemplates.KOBOLD_HUNTER.id,
        0.6,
        1.8,
        2.1,
        new MonsterEquipData([EquipSlotModelsCb.PRIMITIVE_BOW.modelId], 0.56,
            new Vector3(0.35, 0.17, 0), new Vector3(0.01, -0.1, 0.02), 0),
        null,
        null,
        WeaponSoundTypes.BONE,
        BodySoundTypes.HARD,
        null,
        MonsterSoundTypes.KOBOLD,
        MonsterAATypes.RANGED_ARROW,
    ),

    KOBOLD_PACK_LEADER: new MonsterType(
        72,
        MonsterGroups.KOBOLDS_2,
        MonsterTemplates.KOBOLD_PACK_LEADER.id,
        0.6,
        1.8,
        2.1,
        new MonsterEquipData([EquipSlotModelsCb.PRIMITIVE_SWORD.modelId], new Vector3(0.5, 0.65, 0.4),
            new Vector3(0.35, 0, 0), new Vector3(-0.02, -0.02, 0.02), 0, KOBOLD_WEAPON_TRAIL),
        null,
        null,
        WeaponSoundTypes.SWORD,
        BodySoundTypes.HARD,
        WeaponSoundTypes.SWORD,
        MonsterSoundTypes.KOBOLD,
        null,
    ),

    GREAT_SPIDER: createSpiderType(80, MonsterTemplates.GREAT_SPIDER.id, 0.5, 0.9, 1.5),
    GREAT_SPIDER_HATCHLING: createSpiderType(81, MonsterTemplates.GREAT_SPIDER_HATCHLING.id, 0.25, 0.5, 3),
    VENOMOUS_SPIDER: createSpiderType(82, MonsterTemplates.VENOMOUS_SPIDER.id, 0.55, 0.9, 1.75),
    CAVE_SPIDER: createSpiderType(83, MonsterTemplates.CAVE_SPIDER.id, 0.6, 0.91, 1.5),
    WINTER_SPIDER: createSpiderType(84, MonsterTemplates.WINTER_SPIDER.id, 0.66, 1, 1.5, MonsterGroups.WINTER_SPIDERS, 'frostBite'),
    FROST_SPIDER: createSpiderType(85, MonsterTemplates.FROST_SPIDER.id, 0.66, 1, 1.5, MonsterGroups.WINTER_SPIDERS, 'frostBite'),
    ICE_SPIDER: createSpiderType(86, MonsterTemplates.ICE_SPIDER.id, 0.72, 1.09, 1.5, MonsterGroups.WINTER_SPIDERS, 'frostBite'),
    GIANT_RAT: createRatType(90, MonsterTemplates.GIANT_RAT.id),
    SHADOW_RAT: createRatType(91, MonsterTemplates.SHADOW_RAT.id),
    FIRE_RAT: createRatType(92, MonsterTemplates.FIRE_RAT.id, 'fireBreath'),
    GREAT_BAT: createBatType(100, MonsterTemplates.GREAT_BAT.id),
    VAMPIRE_BAT: createBatType(101, MonsterTemplates.VAMPIRE_BAT.id),
    LIGHTNING_BAT: createBatType(102, MonsterTemplates.LIGHTNING_BAT.id, 'batLightning'),
    GRAY_WOLF: createWolfType(110, MonsterTemplates.GRAY_WOLF),
    BLACK_WOLF: createWolfType(111, MonsterTemplates.BLACK_WOLF),

    // CAT TYPES
    HOUSE_CAT: new MonsterType(1001, MonsterGroups.CAT, 1001, 0.6, 1, 6, null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.SOFT, null, MonsterSoundTypes.CAT, null),

    WILD_CAT: new MonsterType(1002, MonsterGroups.CAT, 1001, 0.6, 1, 6, null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.SOFT, null, MonsterSoundTypes.CAT, null),

    DEER: new MonsterType(1101, MonsterGroups.DEERS, 1101, 1, 1.8, 1.8, null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.HARD, null, MonsterSoundTypes.DEER, null),
    HIND: new MonsterType(1102, MonsterGroups.DEERS, 1102, 1, 1.8, 1.8, null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.HARD, null, MonsterSoundTypes.DEER, null),
    SHEEP: new MonsterType(1201, MonsterGroups.SHEEPS, 1201, 0.6, 1, 2.5, null, null, null, WeaponSoundTypes.BONE, BodySoundTypes.SOFT, null, '', null),
}
