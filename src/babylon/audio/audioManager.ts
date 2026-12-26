import { Engine, Scene, Sound, Vector3 } from '@babylonjs/core'
import { Utils } from '@/utils/utils'
import { Settings } from '@/settings/settings'
import type { Item } from '@/data/items/item'
import { AudioUtils } from '@/babylon/audio/audioUtils'
import { BodySoundTypes, MonsterAttackSoundTypes, MonsterSoundTypes, WeaponSoundTypes } from './combatSoundTypes'
import type { DamageElement } from '@game/game/mechanics/constants'
import { ArmorCategories } from '@game/character/items/codebook/armorsCodebook'
import { usesWoodenWeaponMaterials, type WeaponCategory } from '@game/character/items/codebook/weaponsCodebook'

const CAMPFIRE_VOLUME = 1.75
const MENU_CAMPFIRE_VOLUME = CAMPFIRE_VOLUME * 0.8
const MENU_MUSIC_VOLUME_FACTOR = 1.2
const menuTrackVolumeFactors = new WeakMap<Sound, number>()
const spellSounds = new WeakMap<Scene, {casting: Sound, healingCasting: Sound, impact: Sound, healing: Sound, burningFlames: Sound}>()
const SPELL_CASTING_REFERENCE_MS = 1000
const SPELL_VOLUME_FACTOR = 0.7
const MONSTER_RATE_VARIATION = 0.10
const WEAPON_AND_GATHERING_RATE_VARIATION = 0.08
const footstepRateFactors = new WeakMap<Sound, number>()
let partyJoinSoundQueued = false

type SoundVariant = Sound & {defaultVolume: number, defaultPlaybackRate: number}

function randomRateFactor(variation: number) {
    return 1 + (Math.random() * 2 - 1) * variation
}

export const AudioManager = {
    globalVolume: 0.5,
    ambientSoundVolume: 0.5,

    BASE_PATH: './sounds/',
    BASE_PATH_SFX: './sounds/sfx/',
    BASE_PATH_AMBIENT: './sounds/ambient/',
    BASE_PATH_MONSTER: './sounds/monster/',
    BASE_PATH_GUI: './sounds/gui/',

    footStepSounds: new Map<string, Sound>(),
    deathRattleSounds: new Map<string, Sound>(),
    monsterAttackSounds: new Map<string, Sound>(),
    bloodLustSound: null as Sound | null,
    monsterIdleSounds: new Map<number, Sound>(),
    ambientSounds: new Map<object, Sound>(),
    staticObjectSounds: new Map<string, Sound>(),

    swordSwingSounds: [] as SoundVariant[],
    swordHitHardSounds: [] as SoundVariant[],
    swordHitMetalSounds: [] as SoundVariant[],
    boneHitSounds: [] as SoundVariant[],
    swordBlockSounds: [] as SoundVariant[],

    guiButtonClickSound: null as Sound | null,
    guiButtonToggleOnSound: null as Sound | null,
    guiButtonToggleOffSound: null as Sound | null,
    guiTickSound: null as Sound | null,
    guiFailSound: null as Sound | null,
    enchantProcessSound: null as Sound | null,
    enchantSuccessSound: null as Sound | null,
    enchantFailedSound: null as Sound | null,
    skillUpSound: null as Sound | null,
    newQuestSound: null as Sound | null,
    partyJoinSound: null as Sound | null,
    partyLeaveSound: null as Sound | null,

    lowHealthWarningSound: null as Sound | null,
    heartBeatSound: null as Sound | null,
    deathSound: null as Sound | null,
    teleportSound: null as Sound | null,
    reviveSound: null as Sound | null,

    backpackHandleSound: null as Sound | null,
    backpackHandle2Sound: null as Sound | null,

    actualAmbientSound: null as Sound | null,
    menuAudioActive: false,
    menuMusicActive: false,
    menuMusic: null as Sound | null,
    menuMusicFadeTimer: null as ReturnType<typeof setTimeout> | null,

    miningSounds: [] as SoundVariant[],
    lumberJackingSounds: [] as SoundVariant[],
    craftingSounds: new Map<string, Sound>(),

    campingSound: null as Sound | null,
    potionUseSound: null as Sound | null,
    eatSound: null as Sound | null,
    scissorsSound: null as Sound | null,
    doorOpenSound: null as Sound | null,
    doorCloseSound: null as Sound | null,
    stoneSlideSound: null as Sound | null,
    dropSmallItemSound: null as Sound | null,
    dropFullItemSound: null as Sound | null,
    smallItemLandingSound: null as Sound | null,
    equipmentLandingSound: null as Sound | null,
    metalArmorLandingSound: null as Sound | null,
    leatherArmorLandingSound: null as Sound | null,
    metalWeaponLandingSound: null as Sound | null,
    woodenWeaponLandingSound: null as Sound | null,
    dropGoldSound: null as Sound | null,
    collectGoldSound: null as Sound | null,

    initialize(scene: Scene) {
        this.preloadSpellSounds(scene)
        this.monsterIdleSounds.clear()
        this.loadMonsterIdleSound(1201, 'idle_sheep.ogg', scene, {volume: 1.2, playbackRate: 1})
        this.globalVolume = Settings.volume;
        this.ambientSoundVolume = Settings.ambientVolume;

        this.footStepSounds.set(FootStepTypes.SNOW, new Sound("footStepSnow", AudioManager.BASE_PATH_SFX + "steps-snow.ogg", scene, function() {
            AudioManager.footStepSounds.get(FootStepTypes.SNOW)!['loaded'] = true;
            AudioManager.footStepSounds.get(FootStepTypes.SNOW)!['defaultVolume'] = 0.4;
        }, {
            volume: 0.4,
            playbackRate: 1,
            loop: true,
        }))

        this.footStepSounds.set(FootStepTypes.DIRT, new Sound("footStepDirt", AudioManager.BASE_PATH_SFX + "steps-dirt.ogg", scene, function() {
            AudioManager.footStepSounds.get(FootStepTypes.DIRT)!['loaded'] = true;
            AudioManager.footStepSounds.get(FootStepTypes.DIRT)!['defaultVolume'] = 0.8;
        }, {
            volume: 1.1,
            playbackRate: 1,
            loop: true,
        }))

        this.footStepSounds.set(FootStepTypes.WATER, new Sound("footStepWater", AudioManager.BASE_PATH_SFX + "steps-water.ogg", scene, function() {
            AudioManager.footStepSounds.get(FootStepTypes.WATER)!['loaded'] = true;
            AudioManager.footStepSounds.get(FootStepTypes.WATER)!['defaultVolume'] = 0.3;
        }, {
            volume: 0.3,
            playbackRate: 1,
            loop: true,
        }))

        // Battle sounds
        this.loadCombatSounds(scene)
        this.loadSoundArray(this.swordBlockSounds, ["block-sword1.ogg", "block-sword2.ogg"], "swordBlockSound", scene, { volume: 0.5, playbackRate: 0.9 } );

        // Death rattles
        this.loadDeathRattleSound(MonsterSoundTypes.HUMAN_MALE, 'death-human-male.ogg', scene, {volume: 1, playbackRate: 1})
        this.loadDeathRattleSound(MonsterSoundTypes.HUMAN_FEMALE, 'death-human-female.ogg', scene, {volume: 1, playbackRate: 1})
        this.loadDeathRattleSound(MonsterSoundTypes.SKELETON, "death-skeleton.ogg", scene, { volume: 0.7, playbackRate: 0.85 } );
        this.loadDeathRattleSound(MonsterSoundTypes.CAT, "death-cat.ogg", scene, { volume: 0.3, playbackRate: 1 } );
        this.loadDeathRattleSound(MonsterSoundTypes.DEER, "death-deer.ogg", scene, { volume: 0.8, playbackRate: 1 } );
        this.loadDeathRattleSound(MonsterSoundTypes.ZOMBIE, "death-zombie.ogg", scene, { volume: 1, playbackRate: 1 } );
        this.loadDeathRattleSound(MonsterSoundTypes.KOBOLD, "death-kobold.ogg", scene, { volume: 0.64, playbackRate: 1 } );
        this.loadDeathRattleSound(MonsterSoundTypes.WRAITH, "death-wraith.ogg", scene, { volume: 0.6, playbackRate: 1 } );
        this.loadDeathRattleSound(MonsterSoundTypes.SPIDER, "death-spider.ogg", scene, { volume: 1, playbackRate: 1 } );
        this.loadDeathRattleSound(MonsterSoundTypes.RAT, "death-rat.ogg", scene, { volume: 0.75, playbackRate: 1 } );
        this.loadDeathRattleSound(MonsterSoundTypes.WOLF, 'death-wolf.ogg', scene, {volume: 0.75, playbackRate: 1})
        this.loadMonsterAttackSound(MonsterAttackSoundTypes.WRAITH, "att-wraith.ogg", scene, { volume: 0.75, playbackRate: 1 } );
        this.loadMonsterAttackSound(MonsterAttackSoundTypes.RAT, "att-rat.ogg", scene, { volume: 0.51, playbackRate: 1 } );

        // Ambient sounds
        this.loadAmbientSound(AmbientSoundTypes.WINTER_FOREST, "winter-forest.ogg", scene, { volume: AmbientSoundTypes.WINTER_FOREST.defaultVolume, playbackRate: 1, loop: true } );
        this.loadAmbientSound(AmbientSoundTypes.DUNGEON, "dungeon-ambient-1.mp3", scene, { volume: AmbientSoundTypes.DUNGEON.defaultVolume, playbackRate: 1, loop: true } );
        this.actualAmbientSound = this.ambientSounds.get(AmbientSoundTypes.WINTER_FOREST)!;

        // Static object sounds
        this.loadStaticObjectSound("CAMPFIRE", "campfire.ogg", scene, { volume: CAMPFIRE_VOLUME, playbackRate: 1, loop: true } );

        // Mining sounds
        this.loadSoundArray(this.miningSounds, ["mining1.ogg", "mining2.ogg", "mining3.ogg", "mining4.ogg"], "miningSound", scene, { volume: 1, playbackRate: 1 } );

        // Lumberjacking sounds
        this.loadSoundArray(this.lumberJackingSounds, ["lumber1.ogg", "lumber2.ogg", "lumber3.ogg", "lumber4.ogg"], "lumberJackingSound", scene, { volume: 1, playbackRate: 1 } );

        this.potionUseSound = new Sound("potionUse", AudioManager.BASE_PATH_SFX + "use-potion.ogg", scene, function() {
            AudioManager.potionUseSound!['loaded'] = true;
            AudioManager.potionUseSound!['defaultVolume'] = 1;
        }, {
            volume: 1,
            playbackRate: 1,
        });

        this.eatSound = new Sound("eat", AudioManager.BASE_PATH_SFX + "eat.ogg", scene, function() {
            AudioManager.eatSound!['loaded'] = true;
            AudioManager.eatSound!['defaultVolume'] = 1;
        }, {
            volume: 0.75,
            playbackRate: 1,
        });

        this.scissorsSound = new Sound('scissors', AudioManager.BASE_PATH_SFX + 'scissors.ogg', scene, () => {
            AudioManager.scissorsSound!['loaded'] = true
        }, {volume: 1, playbackRate: 1})

        this.campingSound = new Sound("camping", AudioManager.BASE_PATH_SFX + "camping.ogg", scene, function() {
            AudioManager.campingSound!['loaded'] = true;
            AudioManager.campingSound!['defaultVolume'] = 1.25;
        }, {
            volume: 1.25,
            playbackRate: 1,
        });

        this.guiButtonClickSound = new Sound("guiButtonClick", AudioManager.BASE_PATH_GUI + "button-click.ogg", scene, function() {
            AudioManager.guiButtonClickSound!['loaded'] = true;
        }, {
            volume: 1.25,
            playbackRate: 1,
        });

        this.guiButtonToggleOnSound = new Sound("guiButtonToggleOn", AudioManager.BASE_PATH_GUI + "button-toggle-on.ogg", scene, function() {
            AudioManager.guiButtonToggleOnSound!['loaded'] = true;
        }, {
            volume: 0.35,
            playbackRate: 1.25,
        });

        this.guiButtonToggleOffSound = new Sound("guiButtonToggleOff", AudioManager.BASE_PATH_GUI + "button-toggle-off.ogg", scene, function() {
            AudioManager.guiButtonToggleOffSound!['loaded'] = true;
        }, {
            volume: 0.35,
            playbackRate: 1.25,
        });

        this.guiTickSound = new Sound("guiTick", AudioManager.BASE_PATH_GUI + "tick.ogg", scene, function() {
            AudioManager.guiTickSound!['loaded'] = true;
        }, {
            volume: 0.3,
            playbackRate: 1.25,
        });

        this.skillUpSound = new Sound('skillUp', this.BASE_PATH_GUI + 'skillup.ogg', scene)
        this.newQuestSound = new Sound('newQuest', AudioManager.BASE_PATH_GUI + 'new-quest.ogg', scene)
        this.enchantProcessSound = new Sound('enchantProcess', this.BASE_PATH_GUI + 'enchant-process.ogg', scene, undefined, {volume: 1.2})
        this.enchantSuccessSound = new Sound('enchantSuccess', this.BASE_PATH_GUI + 'enchant-success.ogg', scene)
        this.enchantFailedSound = new Sound('enchantFailed', this.BASE_PATH_GUI + 'enchant-failed.ogg', scene)

        const blacksmith = new Sound('blacksmith', this.BASE_PATH_GUI + 'blacksmith.ogg', scene)
        const carpenter = new Sound('carpenter', this.BASE_PATH_GUI + 'carpenter.ogg', scene)
        const leatherwork = new Sound('leatherwork', this.BASE_PATH_GUI + 'leatherwork.ogg', scene)
        const alchemy = new Sound('alchemy', this.BASE_PATH_GUI + 'alchemy.ogg', scene)
        this.craftingSounds = new Map([
            ['NPC_WEAPONS', blacksmith],
            ['NPC_METAL_ARMOR', blacksmith],
            ['NPC_JEWELS', blacksmith],
            ['NPC_BOWS', carpenter],
            ['NPC_STAVES_AND_WANDS', carpenter],
            ['NPC_LEATHER_ARMOR', leatherwork],
            ['NPC_POTIONS', alchemy],
        ])

        this.partyJoinSound = new Sound('partyJoin', AudioManager.BASE_PATH_GUI + 'party-join.ogg', scene, undefined, {
            volume: 0.825,
            playbackRate: 1,
        });

        this.partyLeaveSound = new Sound('partyLeave', AudioManager.BASE_PATH_GUI + 'party-leave.ogg', scene, undefined, {
            volume: 0.45,
            playbackRate: 1,
        });

        this.guiFailSound = new Sound("guiFail", AudioManager.BASE_PATH_GUI + "fail.ogg", scene, function() {
            AudioManager.guiFailSound!['loaded'] = true;
        }, {
            volume: 0.75,
            playbackRate: 1,
        });

        this.lowHealthWarningSound = new Sound("lowHealthWarning", AudioManager.BASE_PATH_SFX + "low-health-warning.ogg", scene, function() {
            AudioManager.lowHealthWarningSound!['loaded'] = true;
        }, {
            volume: 1,
            playbackRate: 1,
        });

        this.heartBeatSound = new Sound("heartBeat", AudioManager.BASE_PATH_SFX + "heartbeat.ogg", scene, function() {
            AudioManager.heartBeatSound!['loaded'] = true;
        }, {
            volume: 0.7,
            playbackRate: 1.1,
            loop: true,
        });

        this.doorOpenSound = new Sound("doorOpen", AudioManager.BASE_PATH_SFX + "open-door.ogg", scene, function() {
            AudioManager.doorOpenSound!['loaded'] = true;
            AudioManager.doorOpenSound!['defaultVolume'] = 1;
        }, {
            volume: 1,
            playbackRate: 1,
        });

        this.doorCloseSound = new Sound("doorClose", AudioManager.BASE_PATH_SFX + "close-door.ogg", scene, function() {
            AudioManager.doorCloseSound!['loaded'] = true;
            AudioManager.doorCloseSound!['defaultVolume'] = 1;
        }, {
            volume: 1,
            playbackRate: 1,
        });

        const stoneSlide = Object.assign(new Sound('stoneSlide', this.BASE_PATH_SFX + 'stone-slide.ogg', scene, () => {
            stoneSlide.loaded = true
        }), {loaded: false, defaultVolume: 1})
        this.stoneSlideSound = stoneSlide
        this.dropSmallItemSound = new Sound('dropSmallItem', this.BASE_PATH_SFX + 'drop-item-small.ogg', scene)
        this.dropFullItemSound = new Sound('dropFullItem', this.BASE_PATH_SFX + 'drop-item-full.ogg', scene)
        this.smallItemLandingSound = new Sound('smallItemLanding', this.BASE_PATH_SFX + 'land-item-small.ogg', scene)
        this.equipmentLandingSound = new Sound('equipmentLanding', this.BASE_PATH_SFX + 'land-item-full.ogg', scene)
        this.metalArmorLandingSound = new Sound('metalArmorLanding', this.BASE_PATH_SFX + 'drop-armor.ogg', scene)
        this.leatherArmorLandingSound = null
        void this.loadLeatherArmorLandingSound(scene, this.equipmentLandingSound)
        this.metalWeaponLandingSound = new Sound('metalWeaponLanding', this.BASE_PATH_SFX + 'drop-metal-weapon.ogg', scene)
        this.woodenWeaponLandingSound = new Sound('woodenWeaponLanding', this.BASE_PATH_SFX + 'drop-wooden-weapon.ogg', scene)
        this.dropGoldSound = new Sound('dropGold', this.BASE_PATH_SFX + 'drop-gold.ogg', scene, undefined, {volume: 0.65, playbackRate: 0.9})
        this.collectGoldSound = new Sound('collectGold', this.BASE_PATH_SFX + 'collect-gold.ogg', scene, undefined, {volume: 0.75, playbackRate: 0.9})

        this.deathSound = new Sound("death", AudioManager.BASE_PATH_SFX + "death.ogg", scene, function() {
            AudioManager.deathSound!['loaded'] = true;
        }, {
            volume: 1,
            playbackRate: 1,
        });

        this.teleportSound = new Sound("teleport", AudioManager.BASE_PATH_SFX + "teleport.ogg", scene, function() {
            AudioManager.teleportSound!['loaded'] = true;
        }, {
            volume: 1,
            playbackRate: 1,
        });

        this.reviveSound = new Sound("revive", AudioManager.BASE_PATH_SFX + "revive.ogg", scene, function() {
            AudioManager.reviveSound!['loaded'] = true;
        }, {
            volume: 1,
            playbackRate: 1,
        });

        this.backpackHandleSound = new Sound("backpackHandle", AudioManager.BASE_PATH_SFX + "backpack-handle.ogg", scene, function() {
            AudioManager.backpackHandleSound!['loaded'] = true;
        }, {
            volume: 1.25,
            playbackRate: 1,
        });

        this.backpackHandle2Sound = new Sound("backpackHandle2", AudioManager.BASE_PATH_SFX + "backpack-handle2.ogg", scene, function() {
            AudioManager.backpackHandle2Sound!['loaded'] = true;
        }, {
            volume: 0.45,
            playbackRate: 1,
        });

        Engine.audioEngine?.setGlobalVolume(this.globalVolume)
        this.setAmbientSoundVolume(this.ambientSoundVolume)
    },

    processOneFrame() {
        // If actual ambient sound is not playing, play it
        if (!this.menuAudioActive && this.actualAmbientSound && !this.actualAmbientSound.isPlaying) {
            this.actualAmbientSound.play();
        }
    },

    initializeMenuMusic(scene: Scene) {
        const tracks = ['the_last_horn.ogg', 'battle_theme.ogg'].map((file, index) => {
            const volumeFactor = file === 'battle_theme.ogg' ? 0.8 : 1
            const music = new Sound('menuMusic' + index, this.BASE_PATH + 'music/' + file, scene, () => {
                if (this.menuMusicActive && this.menuMusic === music) music.play()
            }, {volume: this.ambientSoundVolume * MENU_MUSIC_VOLUME_FACTOR * volumeFactor, loop: false})
            menuTrackVolumeFactors.set(music, volumeFactor)
            music.onEndedObservable.add(() => {
                if (!this.menuMusicActive || this.menuMusic !== music) return
                this.menuMusic = tracks[(index + 1) % tracks.length]
                this.setMenuMusicActive(true)
            })
            return music
        })
        this.menuMusic = tracks[0]
        scene.onDisposeObservable.addOnce(() => {
            if (this.menuMusic && tracks.includes(this.menuMusic)) this.menuMusic = null
        })
    },

    setMenuAudioActive(active: boolean) {
        this.menuAudioActive = active
        this.setMenuMusicActive(active)
        const fire = this.staticObjectSounds.get('CAMPFIRE')
        if (active) {
            this.stopAmbientSound()
            fire?.setVolume(MENU_CAMPFIRE_VOLUME)
            if (fire?.isReady() && !fire.isPlaying) fire.play()
        } else {
            fire?.stop()
            fire?.setVolume(CAMPFIRE_VOLUME)
            this.processOneFrame()
        }
    },

    setMenuMusicActive(active: boolean) {
        const changed = this.menuMusicActive !== active
        this.menuMusicActive = active
        const music = this.menuMusic
        if (!music) return
        if (active) {
            if (this.menuMusicFadeTimer !== null) clearTimeout(this.menuMusicFadeTimer)
            this.menuMusicFadeTimer = null
            music.setVolume(this.ambientSoundVolume * MENU_MUSIC_VOLUME_FACTOR * (menuTrackVolumeFactors.get(music) ?? 1))
            if (music.isReady() && !music.isPlaying) music.play()
        } else if (changed) {
            music.setVolume(0, 1.5)
            this.menuMusicFadeTimer = setTimeout(() => {
                music.stop()
                this.menuMusicFadeTimer = null
            }, 1500)
        }
    },

    loadCombatSounds(scene: Scene) {
        this.loadSoundArray(this.swordSwingSounds, ['swing1.ogg', 'swing2.ogg', 'swing3.ogg'], 'swordSwingSound', scene, {volume: 1, playbackRate: 1})
        this.loadSoundArray(this.swordHitMetalSounds, ['hit-sword-metal1.ogg'], 'swordHitMetalSound', scene, {volume: 0.5, playbackRate: 1})
        this.loadSoundArray(this.swordHitHardSounds, ['hit-sword-hard1.ogg', 'hit-sword-hard2.ogg'], 'swordHitHardSound', scene, {volume: 0.6, playbackRate: 1.1})
        this.loadSoundArray(this.boneHitSounds, ['hit-bone1.ogg'], 'boneHitSound', scene, {volume: 0.6, playbackRate: 1})
        this.loadMonsterAttackSound(MonsterAttackSoundTypes.FLAME, 'common-att-flame.ogg', scene, {volume: 0.75, playbackRate: 1})
        this.loadMonsterAttackSound(MonsterAttackSoundTypes.ICE, 'common-att-ice.ogg', scene, {volume: 0.75, playbackRate: 1})
        this.loadMonsterAttackSound(MonsterAttackSoundTypes.NATURE, 'common-att-nature.ogg', scene, {volume: 0.75, playbackRate: 1})
        this.loadMonsterAttackSound(MonsterAttackSoundTypes.SPIDER, 'att-spider.ogg', scene, {volume: 0.75, playbackRate: 1})
        this.loadMonsterAttackSound(MonsterAttackSoundTypes.WOLF, 'att-wolf.ogg', scene, {volume: 0.75, playbackRate: 1})
        this.bloodLustSound = new Sound('bloodLust', this.BASE_PATH_MONSTER + 'efect_bloodlust.ogg', scene, undefined, {volume: 0.75})
        this.loadMonsterAttackSound(MonsterAttackSoundTypes.LIGHTNING, 'common-att-lightning.ogg', scene, {volume: 1.035, playbackRate: 1})
    },

    loadSoundArray(targetArray: SoundVariant[], fileNames: string[], soundName: string, scene: Scene, options: { volume: number, playbackRate: number }): void {
        // Scene teardown disposes the old sounds; never keep them in random selection.
        targetArray.length = 0
        fileNames.forEach((file, index) => {
            const sound = new Sound(soundName + index, this.BASE_PATH_SFX + file, scene, undefined, options)
            targetArray.push(Object.assign(sound, {defaultVolume: options.volume, defaultPlaybackRate: options.playbackRate}))
        });
    },

    loadDeathRattleSound (type: string, fileName: string, scene: Scene, options: { volume: number, playbackRate: number }) {
        const sound = new Sound('deathRattle' + type, this.BASE_PATH_MONSTER + fileName, scene, undefined, options)
        this.deathRattleSounds.set(type, sound)
    },

    loadMonsterAttackSound(type: string, fileName: string, scene: Scene, options: { volume: number, playbackRate: number }) {
        const sound = new Sound('monsterAttack' + type, this.BASE_PATH_MONSTER + fileName, scene, undefined, options)
        this.monsterAttackSounds.set(type, sound)
    },

    loadMonsterIdleSound(typeId: number, fileName: string, scene: Scene, options: {volume: number, playbackRate: number}) {
        const sound = new Sound('monsterIdle' + typeId, this.BASE_PATH_MONSTER + fileName, scene, () => {
            sound['loaded'] = true
            sound['defaultVolume'] = options.volume
        }, options)
        this.monsterIdleSounds.set(typeId, sound)
    },

    playMonsterIdle(typeId: number, position: Vector3) {
        const source = this.monsterIdleSounds.get(typeId)
        if (!source?.['loaded']) return
        const ratio = AudioUtils.getVolumeRatioByDistance(position)
        if (ratio <= 0) return
        const sound = source.clone()
        if (!sound) return
        sound.setVolume(source.defaultVolume * ratio)
        sound.onEndedObservable.addOnce(() => sound.dispose())
        sound.play()
    },

    loadAmbientSound (type: object, fileName: string, scene: Scene, options: { volume: number, playbackRate: number, loop: boolean }) {
        const sound = new Sound("ambientSound" + type, AudioManager.BASE_PATH_AMBIENT + fileName, scene, function() {
            sound['loaded'] = true;
        }, options);
        this.ambientSounds.set(type, sound);
    },

    loadStaticObjectSound (type: string, fileName: string, scene: Scene, options: { volume: number, playbackRate: number, loop?: boolean }) {
        const sound = new Sound("staticObjectSound" + type, AudioManager.BASE_PATH_SFX + fileName, scene, function() {
            sound['loaded'] = true;
            sound['defaultVolume'] = options.volume;
            if (AudioManager.menuAudioActive && type === 'CAMPFIRE') {
                sound.setVolume(MENU_CAMPFIRE_VOLUME)
                sound.play()
            }
        }, options);
        this.staticObjectSounds.set(type, sound);
    },

    updateFootstepSound(sound: Sound, speed: number, volume: number) {
        // Keep the variation stable while the loop follows movement speed.
        if (!sound.isPlaying) footstepRateFactors.set(sound, randomRateFactor(0.05))
        sound.setPlaybackRate(speed * (footstepRateFactors.get(sound) ?? 1))
        sound.setVolume(volume)
        if (!sound.isPlaying) sound.play()
    },

    playWeaponSwing(type: string, position?: Vector3, emphasized: boolean = false) {
        const volumeRatio = position ? AudioUtils.getVolumeRatioByDistance(position) : 1
        const volumeMultiplier = emphasized ? 1.4 : 1
        switch (type) {
            case WeaponSoundTypes.SWORD:
                this.playRandomSound(this.swordSwingSounds, volumeRatio, 1, volumeMultiplier)
                break;
            case WeaponSoundTypes.BONE:
                this.playRandomSound(this.swordSwingSounds, volumeRatio, 1, volumeMultiplier)
                break;
        }
    },

    playPreviewWeaponSound(phase: 'swing' | 'hit') {
        this.playRandomSound(phase === 'swing' ? this.swordSwingSounds : this.boneHitSounds)
    },

    playWeaponHit(weaponType: string, targetType: string, position?: Vector3, emphasized = false, element?: DamageElement) {
        const volumeRatio = position ? AudioUtils.getVolumeRatioByDistance(position) : 1
        const playbackRateMultiplier = emphasized ? 0.6 : 1
        const volumeMultiplier = emphasized ? 1.6 : 1
        switch (weaponType) {
            case WeaponSoundTypes.SWORD:
                switch (targetType) {
                    case BodySoundTypes.SOFT:
                    case BodySoundTypes.HARD:
                        this.playRandomSound(this.swordHitHardSounds, volumeRatio, playbackRateMultiplier, volumeMultiplier)
                        break
                    case BodySoundTypes.METAL:
                        this.playRandomSound(this.swordHitMetalSounds, volumeRatio, playbackRateMultiplier, volumeMultiplier)
                        break
                }
                break
            case WeaponSoundTypes.BONE:
                this.playRandomSound(this.boneHitSounds, volumeRatio, playbackRateMultiplier, volumeMultiplier)
                break
        }
        const elementalSound = element && weaponHitElementSounds[element]
        if (elementalSound) this.playMonsterAttack(elementalSound, position)
    },

    playWeaponBlocked(targetType: string, position: Vector3) {
        const volumeRatio = AudioUtils.getVolumeRatioByDistance(position)
        switch (targetType) {
            case WeaponSoundTypes.SWORD:
                this.playRandomSound(this.swordBlockSounds, volumeRatio)
                break;
        }
    },

    playMiningSound(position: Vector3) {
        const volumeRatio = AudioUtils.getVolumeRatioByDistance(position)
        this.playRandomSound(this.miningSounds, volumeRatio)
    },

    playShearingSound() {
        if (this.scissorsSound?.['loaded']) this.scissorsSound.play()
    },

    playLumberJackingSound(position: Vector3) {
        const volumeRatio = AudioUtils.getVolumeRatioByDistance(position)
        this.playRandomSound(this.lumberJackingSounds, volumeRatio)
    },

    playPotionSound(position: Vector3) {
        const volumeRatio = AudioUtils.getVolumeRatioByDistance(position)
        this.potionUseSound!.setVolume(this.potionUseSound!.defaultVolume * volumeRatio)
        if (this.potionUseSound!['loaded']) {
            this.potionUseSound!.play();
        }
    },

    playCampingSound(position: Vector3) {
        const volumeRatio = AudioUtils.getVolumeRatioByDistance(position)
        this.campingSound!.setVolume(this.campingSound!.defaultVolume * volumeRatio)
        if (this.campingSound!['loaded']) {
            this.campingSound!.play();
        }
    },

    preloadSpellSounds(scene: Scene) {
        if (!spellSounds.has(scene)) {
            spellSounds.set(scene, {
                casting: new Sound('spellCasting', '/sounds/spells/spell_casting_1.ogg', scene, undefined, {volume: 0.8}),
                healingCasting: new Sound('spellHealingCasting', '/sounds/spells/spell_casting_2.ogg', scene, undefined, {volume: 0.96}),
                impact: new Sound('spellImpact', '/sounds/spells/spell_impact_2.ogg', scene, undefined, {volume: 0.576}),
                healing: new Sound('spellHealing', '/sounds/spells/spell_healing.ogg', scene, undefined, {volume: 0.5103}),
                burningFlames: new Sound('spellBurningFlames', '/sounds/spells/spell_burning_flame.ogg', scene, undefined, {volume: 0.576}),
            })
        }
    },

    playSpellCastingSound(scene: Scene, castDurationMs: number, position?: Vector3, healing = false): (() => void) | undefined {
        return this.playSpellSound(spellSounds.get(scene)?.[healing ? 'healingCasting' : 'casting'],
            position, SPELL_CASTING_REFERENCE_MS / castDurationMs)
    },

    playSpellImpactSound(scene: Scene, position?: Vector3) {
        this.playSpellSound(spellSounds.get(scene)?.impact, position)
    },

    playSpellHealingSound(scene: Scene, position?: Vector3) {
        this.playSpellSound(spellSounds.get(scene)?.healing, position)
    },

    playBurningFlamesSound(scene: Scene, position?: Vector3) {
        this.playSpellSound(spellSounds.get(scene)?.burningFlames, position)
    },

    playSpellSound(source: Sound | undefined, position?: Vector3, playbackRate = 1): (() => void) | undefined {
        if (!source?.isReady()) return
        const volume = source.getVolume() * SPELL_VOLUME_FACTOR * (position ? AudioUtils.getVolumeRatioByDistance(position) : 1)
        if (volume <= 0) return
        const sound = source.clone()
        if (!sound) return
        sound.setVolume(volume)
        sound.setPlaybackRate(playbackRate)
        let disposed = false
        const dispose = () => {
            if (disposed) return
            disposed = true
            sound.dispose()
        }
        sound.onEndedObservable.addOnce(dispose)
        sound.play()
        return dispose
    },

    playSoundByName(soundName: string) {
        switch (soundName) {
            case 'eat':
                if (this.eatSound && this.eatSound['loaded']) {
                    this.eatSound.play()
                }
                break
        }
    },

    playStaticObjectSound(soundKey: string, volumeRatio: number) {
        const sound = this.staticObjectSounds.get(soundKey)
        if (!sound) {
            return
        }

        sound.setVolume((sound.defaultVolume || 1) * volumeRatio)
        if (sound['loaded'] && !sound.isPlaying) {
            sound.play()
        }
    },

    stopPlayingStaticObjectSound(soundKey: string) {
        const sound = this.staticObjectSounds.get(soundKey)
        if (!sound || !sound.isPlaying) {
            return
        }

        sound.stop()
    },

    playRandomSound(soundArray: SoundVariant[], volumeRatio: number = 1, playbackRateMultiplier: number = 1, volumeMultiplier: number = 1) {
        const sourceSound = soundArray[Utils.rollDice(soundArray.length, true)]
        if (!sourceSound?.isReady() || volumeRatio <= 0) return

        // A Babylon clone shares the audio buffer but has independent rate and gain.
        const sound = sourceSound.isPlaying ? sourceSound.clone() : sourceSound
        if (!sound) return
        sound.setVolume(Math.min(2, sourceSound.defaultVolume * volumeRatio * volumeMultiplier))
        const baseRate = sourceSound.defaultPlaybackRate * playbackRateMultiplier
        sound.setPlaybackRate(baseRate * randomRateFactor(WEAPON_AND_GATHERING_RATE_VARIATION))
        if (sound !== sourceSound) sound.onEndedObservable.addOnce(() => sound.dispose())
        sound.play()
    },

    playDoorOpenSound(position: Vector3) {
        this.playSoundAt(this.doorOpenSound, position)
    },

    playDoorCloseSound(position: Vector3) {
        this.playSoundAt(this.doorCloseSound, position)
    },

    playStoneSlideSound(position: Vector3) {
        this.playSoundAt(this.stoneSlideSound, position)
    },

    playDropSmallItemSound(position: Vector3) {
        this.playSoundAt(this.dropSmallItemSound, position)
    },

    playDropFullItemSound(position: Vector3) {
        this.playSoundAt(this.dropFullItemSound, position)
    },

    async loadLeatherArmorLandingSound(scene: Scene, equipmentSound: Sound) {
        try {
            const response = await fetch(this.BASE_PATH_SFX + 'drop-leather-armor.ogg')
            if (!response.ok) return
            const bytes = await response.arrayBuffer()
            // Some hosts serve the application page for missing public assets.
            if (bytes.byteLength < 4 || new DataView(bytes).getUint32(0) !== 0x4f676753) return
            if (scene.isDisposed || this.equipmentLandingSound !== equipmentSound) return
            this.leatherArmorLandingSound = new Sound('leatherArmorLanding', bytes, scene)
        } catch {
            // Leather armor uses the generic equipment impact until its clip is available.
        }
    },

    playItemLandingSound(position: Vector3, item: Item) {
        let sound: Sound | null = null
        if (item.cbType === 'A') {
            sound = item.armorCategory === ArmorCategories.LEATHER ? this.leatherArmorLandingSound : this.metalArmorLandingSound
        } else if (item.cbType === 'W') {
            const wooden = usesWoodenWeaponMaterials(item.weaponCategory as WeaponCategory)
            sound = wooden ? this.woodenWeaponLandingSound : this.metalWeaponLandingSound
        }
        const fallback = item.isEquippable() ? this.equipmentLandingSound : this.smallItemLandingSound
        this.playSoundAt(sound?.isReady() ? sound : fallback, position)
    },

    playDropGoldSound(position: Vector3) {
        this.playSoundAt(this.dropGoldSound, position, 0.25)
    },

    playSpendGoldSound() {
        this.playSoundAt(this.dropGoldSound)
    },

    playCollectGoldSound() {
        if (this.collectGoldSound?.isReady()) this.collectGoldSound.play()
    },

    playCraftingSound(type: string, position?: Vector3) {
        return this.playSoundAt(this.craftingSounds.get(type) ?? null, position)
    },

    playSoundAt(sourceSound: (Sound & {defaultVolume?: number}) | null, position?: Vector3, delaySeconds = 0, rateVariation = 0): (() => void) | undefined {
        if (!sourceSound?.isReady()) return
        const volume = (sourceSound.defaultVolume ?? sourceSound.getVolume()) * (position ? AudioUtils.getVolumeRatioByDistance(position) : 1)
        if (volume <= 0) return
        const sound = sourceSound.clone()
        if (!sound) return
        sound.setVolume(volume)
        if (rateVariation) sound.setPlaybackRate(sourceSound.getPlaybackRate() * randomRateFactor(rateVariation))
        let disposed = false
        const dispose = () => {
            if (disposed) return
            disposed = true
            sound.dispose()
        }
        sound.onEndedObservable.addOnce(dispose)
        sound.play(delaySeconds)
        return dispose
    },

    playDeathRattle(type: string, position: Vector3) {
        this.playSoundAt(this.deathRattleSounds.get(type) ?? null, position, 0, MONSTER_RATE_VARIATION)
    },

    playGuiButtonClick() {
        if (this.guiButtonClickSound && this.guiButtonClickSound['loaded']) {
            this.guiButtonClickSound.play();
        }
    },

    playGuiButtonToggle(on: boolean) {
        const sound = on ? this.guiButtonToggleOnSound : this.guiButtonToggleOffSound;
        if (sound && sound['loaded']) {
            sound.play();
        }
    },

    playGuiTick() {
        if (this.guiTickSound && this.guiTickSound['loaded']) {
            this.guiTickSound.play();
        }
    },

    playGuiFail() {
        if (this.guiFailSound && this.guiFailSound['loaded']) {
            this.guiFailSound.play();
        }
    },

    playPurificationProcess(): (() => void) | undefined {
        const sound = this.enchantProcessSound
        if (!sound?.isReady()) return
        sound.play()
        return () => sound.stop()
    },

    playPurificationResult(openedSlots: number) {
        this.playSoundAt(openedSlots > 0 ? this.enchantSuccessSound : this.enchantFailedSound)
    },

    playSkillUp() {
        if (this.skillUpSound?.isReady()) this.skillUpSound.play()
    },

    playNewQuest() {
        if (this.newQuestSound?.isReady()) {
            this.newQuestSound.play()
        }
    },

    playPartyJoin() {
        const sound = this.partyJoinSound
        if (!sound?.isReady() || partyJoinSoundQueued) return
        // Completing a quest objective can also add a companion in the same response.
        partyJoinSoundQueued = true
        queueMicrotask(() => {
            partyJoinSoundQueued = false
            if (this.partyJoinSound === sound) sound.play()
        })
    },

    playPartyLeave() {
        if (this.partyLeaveSound?.isReady()) {
            this.partyLeaveSound.play()
        }
    },

    playLowHealthWarning() {
        if (this.lowHealthWarningSound && this.lowHealthWarningSound['loaded']) {
            this.lowHealthWarningSound.play();
        }
    },

    playHeartBeat() {
        if (this.heartBeatSound && this.heartBeatSound['loaded'] && !this.heartBeatSound.isPlaying) {
            this.heartBeatSound.play();
        }
    },

    playBloodLustSound(position?: Vector3) {
        this.playSoundAt(this.bloodLustSound, position)
    },

    playMonsterAttack(type: string | null, position?: Vector3) {
        if (type == null) return
        this.playSoundAt(this.monsterAttackSounds.get(type) ?? null, position, 0, MONSTER_RATE_VARIATION)
    },

    playDeath() {
        if (this.deathSound && this.deathSound['loaded']) {
            this.deathSound.play();
        }
    },

    playTeleport() {
        if (this.teleportSound && this.teleportSound['loaded']) {
            this.teleportSound.play();
        }
    },

    playRevive() {
        if (this.reviveSound && this.reviveSound['loaded']) {
            this.reviveSound.play();
        }
    },

    playBackpackHandle() {
        if (this.backpackHandleSound && this.backpackHandleSound['loaded']) {
            this.backpackHandleSound.play();
        }
    },

    playBackpackHandle2() {
        if (this.backpackHandle2Sound && this.backpackHandle2Sound['loaded']) {
            this.backpackHandle2Sound.play();
        }
    },

    setHeartBeatVolume(volume: number) {
        if (this.heartBeatSound) {
            this.heartBeatSound.setVolume(volume);
        }
    },

    setAmbientSoundVolume(volume: number) {
        this.ambientSoundVolume = volume
        if (this.menuMusicActive && this.menuMusic) {
            this.menuMusic.setVolume(volume * MENU_MUSIC_VOLUME_FACTOR * (menuTrackVolumeFactors.get(this.menuMusic) ?? 1))
        }
        Object.keys(AmbientSoundTypes).forEach((key) => {
            const ambientSound = this.ambientSounds.get(AmbientSoundTypes[key]);
            if (ambientSound) {
                ambientSound.setVolume(volume * AmbientSoundTypes[key].defaultVolume);
            }
        });
    },

    setAmbientSoundForEnvironment(environmentType: 'outdoor' | 'indoor') {
        const ambientType = environmentType === 'indoor'
            ? AmbientSoundTypes.DUNGEON
            : AmbientSoundTypes.WINTER_FOREST
        const ambientSound = this.ambientSounds.get(ambientType)

        if (!ambientSound || ambientSound === this.actualAmbientSound) {
            return
        }

        this.stopAmbientSound()
        this.actualAmbientSound = ambientSound
        if (!this.menuAudioActive) this.actualAmbientSound.play()
    },

    stopAmbientSound() {
        if (this.actualAmbientSound && this.actualAmbientSound.isPlaying) {
            this.actualAmbientSound.stop();
        }
    },

    stopHeartBeat() {
        if (this.heartBeatSound && this.heartBeatSound.isPlaying) {
            this.heartBeatSound.stop();
        }
    },

    setGlobalVolume(volume: number) {
        this.globalVolume = volume;
        Engine.audioEngine?.setGlobalVolume(this.globalVolume);
    },

}

export const FootStepTypes = {
    SNOW: 'SNOW',
    DIRT: 'DIRT',
    WATER: 'WATER',
}

export const AmbientSoundTypes = {
    WINTER_FOREST: {name: 'WINTER-FOREST', defaultVolume: 1},
    DUNGEON: {name: 'DUNGEON', defaultVolume: 0.5},
}

export const FootStepSpeeds = {
    SNOW_WALK: 1.02,
    SNOW_RUN: 1.12,
    DIRT_WALK: 0.7,
    DIRT_RUN: 0.78,
    WATER_WALK: 0.75,
    WATER_RUN: 0.85,
}

const weaponHitElementSounds: Record<DamageElement, string> = {
    fire: MonsterAttackSoundTypes.FLAME,
    water: MonsterAttackSoundTypes.ICE,
    air: MonsterAttackSoundTypes.LIGHTNING,
    nature: MonsterAttackSoundTypes.NATURE,
}
