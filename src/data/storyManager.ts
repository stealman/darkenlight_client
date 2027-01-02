import {Color4, Matrix, ParticleSystem, Sound, Vector3, Viewport} from '@babylonjs/core'
import type {FreeCamera, Scene} from '@babylonjs/core'
import {computed, ref, shallowRef} from 'vue'
import {AudioManager} from '@/babylon/audio/audioManager'
import {getCavernDustTexture} from '@/babylon/world/cavernDust'
import {OverlayManager} from '@/gui/overlay/overlayManager'
import {t} from '@/i18n'
import {Connector} from '@/network/connector'
import {ConversationReplyMsg, FinishAwakeningMsg} from '@/network/messages'
import type {AwakeningResultData} from '@/network/messageIfs'
import type {EscapeQuestObjectives, EscapeQuestProgress} from '@game/game/storyManager'
import type {ConversationPage} from '@game/game/story/conversation'
import type {StoryPassageRestriction} from '@game/game/story/passageRestrictions'
import type {MineCleanupState, NpcQuestMarker, NpcQuestState} from '@game/game/story/npcQuests'
import {mineNestKey, type MineNestTarget} from '@game/game/story/mineCleanupNests'
import {canMineOreInWorld, STARTER_MINE_ID, STARTER_MINE_EXIT_WORLD_ID} from '@game/game/story/starterMine'
import {MyPlayer} from './myPlayer'

const TREMOR_DURATION = 3.2
const phase = ref<'loading' | 'settling' | 'lying' | 'rising' | 'saving' | 'retry' | null>(null)
const promptStyle = shallowRef({left: '50%', top: '58%'})
const cameraOffset = Vector3.Zero()
const projection = Vector3.Zero()
const viewport = new Viewport(0, 0, 1, 1)
let elapsed = 0
let reducedMotion = false
let rumble: Sound | null = null
const escapeQuest = ref<EscapeQuestProgress>()
const escapeQuestActive = computed(() => !!escapeQuest.value && escapeQuest.value !== 'completed')
const mineCleanupActive = ref(false)
const mineCleanup = shallowRef<MineCleanupState>()
const destroyedMineNests = new Set<string>()
const mineCleanupText = 'story.actOne.mineCleanup.'
const missingPrisonerText = 'story.actOne.missingPrisoner.'
const missingPrisoner = shallowRef<NpcQuestState['missingPrisoner']>()
const lostWandText = 'story.actOne.lostWand.'
const lostWand = shallowRef<NpcQuestState['lostWand']>()
const noMineNests = [] as const
const npcQuestMarkers = new Map<number, NpcQuestMarker>()
const escapeObjectives = ref<EscapeQuestObjectives>({})
export type QuestAnnouncement = {title: string, kind: 'new' | 'completed', foreground?: true}
const questAnnouncement = ref<QuestAnnouncement | null>(null)
const conversation = shallowRef<ConversationPage | null>(null)
const passageRestriction = ref<StoryPassageRestriction | null>(null)
const awaitingReply = ref(false)
const finishingEscape = ref(false)
let exitAnnouncementTimer: ReturnType<typeof setTimeout> | undefined
let arrivalConversation: ConversationPage | undefined
const questUnread = ref(false)
const questObjectivesUnread = ref(false)
const escapeTitle = 'story.escapeMine.title'

export type QuestObjective = {text: string, completed: boolean, remaining?: number}
type QuestEntry = {id: string, title: string, active: boolean, description: string, objectives: QuestObjective[]}
type QuestSection = {id: string, title?: string, quests: QuestEntry[]}

const questSections = computed<QuestSection[]>(() => {
    const sections: QuestSection[] = []
    const progress = escapeQuest.value
    if (progress) {
        const objectives: QuestObjective[] = []
        const {ulrik, clearedWithUlrik} = escapeObjectives.value
        if (ulrik) objectives.push({text: 'story.escapeMine.objectives.helpUlrik', completed: ulrik === 'helped'})
        if (progress !== 'findExit') objectives.push({text: 'story.escapeMine.objectives.clearPassage', completed: clearedWithUlrik === true})
        sections.push({
            id: 'prologue',
            quests: [{
                id: 'escapeMine', title: escapeTitle, active: escapeQuestActive.value,
                description: `story.escapeMine.stages.${progress}`, objectives,
            }],
        })
    }
    const cleanup = mineCleanup.value
    const prisoner = missingPrisoner.value
    const wand = lostWand.value
    if (progress === 'completed' || mineCleanupActive.value || cleanup || prisoner || wand) {
        const quests: QuestEntry[] = []
        if (mineCleanupActive.value || cleanup) {
            const objectives: QuestObjective[] = cleanup ? [
                {text: mineCleanupText + 'spiderNests', remaining: cleanup.spiders, completed: cleanup.spiders === 0},
                {text: mineCleanupText + 'ratNests', remaining: cleanup.rats, completed: cleanup.rats === 0},
            ] : []
            if (cleanup?.canReport || cleanup?.status === 'completed') {
                objectives.push({text: mineCleanupText + 'reportObjective', completed: cleanup.status === 'completed'})
            }
            quests.push({
                id: 'mineCleanup', title: mineCleanupText + 'title', active: mineCleanupActive.value,
                description: mineCleanupText + 'description', objectives,
            })
        }
        if (prisoner) {
            const objectives = [{text: missingPrisonerText + 'findObjective', completed: prisoner.status !== 'searching'}]
            if (prisoner.status !== 'searching') {
                objectives.push({text: missingPrisonerText + 'returnObjective', completed: prisoner.status === 'completed'})
            }
            quests.push({
                id: 'missingPrisoner', title: missingPrisonerText + 'title', active: prisoner.status !== 'completed',
                description: missingPrisonerText + 'description', objectives,
            })
        }
        if (wand) {
            const objectives: QuestObjective[] = [
                {text: lostWandText + 'chestObjective', completed: wand.status !== 'searching'},
            ]
            if (wand.status !== 'searching') objectives.push({text: lostWandText + 'returnObjective', completed: wand.status === 'completed'})
            quests.push({
                id: 'lostWand', title: lostWandText + 'title', active: wand.status !== 'completed',
                description: lostWandText + 'description', objectives,
            })
        }
        sections.push({id: 'actOne', title: 'story.actOne.title', quests})
    }
    return sections
})

const activeQuest = computed(() => questSections.value.flatMap(section => section.quests).find(quest => quest.active))

function notifyObjectiveChanges(previous: QuestObjective[] | undefined) {
    if (!previous) return
    const changed = activeQuest.value?.objectives.some(objective => {
        const before = previous.find(candidate => candidate.text === objective.text)
        return !before || (!before.completed && objective.completed)
    })
    if (changed) {
        questObjectivesUnread.value = true
        AudioManager.playPartyJoin()
    }
}

export const StoryManager = {
    blocked: computed(() => phase.value !== null),
    prompt: computed(() => phase.value === 'lying' || phase.value === 'retry' ? phase.value : null),
    promptStyle,
    questSections,
    activeQuest,
    escapeQuestCompleted: computed(() => escapeQuest.value === 'completed'),
    characterProgressionLocked: computed(() => escapeQuestActive.value || phase.value !== null
        || (escapeQuest.value === 'completed' && conversation.value !== null && !conversation.value.closeLocally)),
    npcQuestMarkers,
    get oreMiningAvailable() {
        return canMineOreInWorld(MyPlayer.worldId, mineCleanup.value?.status, MyPlayer.myChar?.className === 'GM')
    },
    get mineNestTargets(): readonly MineNestTarget[] {
        return MyPlayer.worldId === STARTER_MINE_ID ? mineCleanup.value?.targets ?? noMineNests : noMineNests
    },
    get missingPrisonerTarget() {
        const target = missingPrisoner.value?.target
        if (target?.worldId === MyPlayer.worldId) return target
    },
    get missingPrisonerMarker() {
        if (missingPrisoner.value?.status === 'searching') return this.missingPrisonerTarget
    },
    get lostWandChestMarker() {
        if (MyPlayer.worldId === STARTER_MINE_EXIT_WORLD_ID) return lostWand.value?.chest
    },
    isMineNestDestroyed(type: number, x: number, z: number) {
        return MyPlayer.worldId === STARTER_MINE_ID && destroyedMineNests.has(mineNestKey(type, x, z))
    },
    questAnnouncement,
    questUnread,
    questObjectivesUnread,
    conversation,
    awaitingReply,
    passageRestriction,
    interactionBlocked: computed(() => finishingEscape.value || conversation.value !== null
        || passageRestriction.value !== null || MyPlayer.teleportPrompt.value !== null),

    showPassageRestriction(reason: StoryPassageRestriction | null) {
        MyPlayer.stopMovementForTeleport()
        passageRestriction.value = reason ?? 'mineClosed'
    },

    tracksMineExit(worldId: number, destinationWorldId?: number) {
        return escapeQuestActive.value && worldId === STARTER_MINE_ID && destinationWorldId === STARTER_MINE_EXIT_WORLD_ID
    },

    receiveNpcQuestState(state: NpcQuestState) {
        npcQuestMarkers.clear()
        for (const marker of state.markers) npcQuestMarkers.set(marker.npcId, marker)
        mineCleanupActive.value = state.mineCleanupActive
        mineCleanup.value = state.mineCleanup
        const foundPrisoner = missingPrisoner.value?.status === 'searching' && state.missingPrisoner?.status === 'found'
        missingPrisoner.value = state.missingPrisoner
        const foundWand = lostWand.value?.status === 'searching' && state.lostWand?.status === 'found'
        lostWand.value = state.lostWand
        const destroyed = state.mineCleanup?.destroyed ?? noMineNests
        const changed = destroyedMineNests.size !== destroyed.length || destroyed.some(key => !destroyedMineNests.has(key))
        if (changed) {
            destroyedMineNests.clear()
            for (const key of destroyed) destroyedMineNests.add(key)
        }
        if (state.acceptedQuestTitle) {
            questAnnouncement.value = {title: state.acceptedQuestTitle, kind: 'new', foreground: true}
            questUnread.value = true
        }
        if (state.nestDestroyed || foundPrisoner || foundWand) {
            questObjectivesUnread.value = true
            AudioManager.playPartyJoin()
        }
        if (state.completedQuestTitle) {
            questAnnouncement.value = {title: state.completedQuestTitle, kind: 'completed', foreground: true}
            questUnread.value = true
        }
        return changed && state.worldId === STARTER_MINE_ID
    },

    onWorldReady() {
        if (arrivalConversation) this.receiveConversation(arrivalConversation)
        clearTimeout(exitAnnouncementTimer)
        if (MyPlayer.worldId !== STARTER_MINE_EXIT_WORLD_ID || !escapeQuestActive.value || finishingEscape.value
            || MyPlayer.isDead.value) return
        exitAnnouncementTimer = setTimeout(() => {
            if (MyPlayer.worldId !== STARTER_MINE_EXIT_WORLD_ID || !escapeQuestActive.value || MyPlayer.worldTransitionPending
                || MyPlayer.isDead.value) return
            MyPlayer.stopMove()
            finishingEscape.value = true
            questAnnouncement.value = {title: escapeTitle, kind: 'completed'}
        }, 2000)
    },

    dismissQuestAnnouncement() {
        const finished = questAnnouncement.value?.kind === 'completed' && questAnnouncement.value.title === escapeTitle
        questAnnouncement.value = null
        if (finished) this.replyToConversation('open')
    },

    replyToConversation(reply: string) {
        if (awaitingReply.value) return
        if (conversation.value?.closeLocally) {
            if (conversation.value.replies.some(option => option.id === reply)) this.receiveConversation(null)
            return
        }
        awaitingReply.value = true
        Connector.sendMessage(new ConversationReplyMsg({reply}))
    },

    receiveConversation(page: ConversationPage | null) {
        if (page && MyPlayer.worldTransitionPending) {
            arrivalConversation = page
            return
        }
        arrivalConversation = undefined
        conversation.value = page
        awaitingReply.value = false
        if (!page) finishingEscape.value = false
    },

    initializeQuests(progress?: EscapeQuestProgress, objectives: EscapeQuestObjectives = {}) {
        escapeQuest.value = progress
        escapeObjectives.value = objectives
        questAnnouncement.value = null
        questUnread.value = false
        questObjectivesUnread.value = false
    },

    receiveEscapeQuestProgress(progress: EscapeQuestProgress) {
        if (escapeQuest.value === progress) return
        const previous = activeQuest.value?.objectives
        escapeQuest.value = progress
        questUnread.value = true
        notifyObjectiveChanges(previous)
    },

    receiveEscapeQuestObjectives(update: EscapeQuestObjectives) {
        const current = escapeObjectives.value
        const next = {...current, ...update}
        if (next.ulrik === current.ulrik && next.clearedWithUlrik === current.clearedWithUlrik) return
        const previous = activeQuest.value?.objectives
        escapeObjectives.value = next
        if (previous) questUnread.value = true
        notifyObjectiveChanges(previous)
    },

    prepareAwakening(scene: Scene) {
        phase.value = 'loading'
        MyPlayer.myModel?.playGetUpAnimation()
        rumble = new Sound('mineCollapse', AudioManager.BASE_PATH_SFX + 'mine-collapse.ogg', scene, () => {
            if (phase.value === 'settling' && elapsed < 0.6) rumble?.play()
        }, {volume: 0.72})
    },

    startAwakening(scene: Scene) {
        if (phase.value !== 'loading') return
        phase.value = 'settling'
        reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        elapsed = 0
        createAwakeningDust(scene, MyPlayer.myModel?.node.getAbsolutePosition() ?? MyPlayer.myChar.pos)
        if (rumble?.isReady()) rumble.play()
    },

    beforeRender(timeRate: number, camera: FreeCamera) {
        if (phase.value !== 'settling') return
        elapsed += timeRate
        if (elapsed >= TREMOR_DURATION) {
            phase.value = 'lying'
            return
        }
        if (reducedMotion) return
        const strength = 0.075 * (1 - elapsed / TREMOR_DURATION) ** 2
        cameraOffset.set(Math.sin(elapsed * 31) * strength, Math.sin(elapsed * 43) * strength * 0.6,
            Math.sin(elapsed * 27) * strength * 0.55)
        camera.position.addInPlace(cameraOffset)
    },

    afterRender(scene: Scene, camera: FreeCamera) {
        if (phase.value === 'settling') {
            camera.position.subtractInPlace(cameraOffset)
            cameraOffset.setAll(0)
        }
        if (!this.prompt.value) return

        const engine = scene.getEngine()
        const width = engine.getRenderWidth()
        const height = engine.getRenderHeight()
        camera.viewport.toGlobalToRef(width, height, viewport)
        Vector3.ProjectToRef(MyPlayer.myModel?.node.getAbsolutePosition() ?? MyPlayer.myChar.pos,
            Matrix.IdentityReadOnly, scene.getTransformMatrix(), viewport, projection)
        const left = Math.max(12, Math.min(88, 100 * projection.x / width)).toFixed(2) + '%'
        const top = Math.max(12, Math.min(83, 100 * projection.y / height)).toFixed(2) + '%'
        if (left !== promptStyle.value.left || top !== promptStyle.value.top) promptStyle.value = {left, top}
    },

    standUp() {
        if (phase.value === 'retry') {
            this.saveAwakening()
        } else if (phase.value === 'lying') {
            phase.value = 'rising'
            const model = MyPlayer.myModel
            if (model) model.playGetUpAnimation(() => {
                if (phase.value !== 'rising') return
                model.stopAnimation()
                this.saveAwakening()
            })
            else this.saveAwakening()
        }
    },

    saveAwakening() {
        phase.value = 'saving'
        Connector.sendMessage(new FinishAwakeningMsg())
    },

    receiveAwakeningResult(data: AwakeningResultData) {
        if (phase.value !== 'saving') return
        if (!data.success) {
            phase.value = 'retry'
            return
        }
        if (data.escapeQuest && !escapeQuest.value) {
            this.receiveEscapeQuestProgress(data.escapeQuest)
            questAnnouncement.value = {title: escapeTitle, kind: 'new'}
        }
        phase.value = null
        const {id, name} = MyPlayer.myChar
        OverlayManager.addSpeech({id, name, text: t('story.escapeMine.awakening.line'), time: Date.now()})
    },

    reset() {
        npcQuestMarkers.clear()
        mineCleanupActive.value = false
        mineCleanup.value = undefined
        missingPrisoner.value = undefined
        lostWand.value = undefined
        destroyedMineNests.clear()
        passageRestriction.value = null
        clearTimeout(exitAnnouncementTimer)
        finishingEscape.value = false
        this.receiveConversation(null)
        phase.value = null
        this.initializeQuests()
        rumble?.dispose()
        rumble = null
        cameraOffset.setAll(0)
    },
}

function createAwakeningDust(scene: Scene, origin: Vector3) {
    const dust = new ParticleSystem('awakeningDust', 180, scene)
    dust.renderingGroupId = 1
    scene.setRenderingAutoClearDepthStencil(1, false)
    dust.particleTexture = getCavernDustTexture(scene)
    dust.emitter = origin.clone()
    dust.minEmitBox.set(-4.4, 0.15, -4.4)
    dust.maxEmitBox.set(4.4, 2.5, 4.4)
    dust.direction1.set(-0.45, -0.035, -0.5)
    dust.direction2.set(0.5, 0.06, 0.5)
    dust.minEmitPower = 0.25
    dust.maxEmitPower = 0.8
    dust.minLifeTime = 6.5
    dust.maxLifeTime = 11
    dust.minInitialRotation = -Math.PI
    dust.maxInitialRotation = Math.PI
    dust.minAngularSpeed = -0.16
    dust.maxAngularSpeed = 0.16
    dust.blendMode = ParticleSystem.BLENDMODE_STANDARD
    dust.addSizeGradient(0, 0.9, 2)
    dust.addSizeGradient(1, 1.65, 3.1)
    dust.addColorGradient(0, new Color4(0.64, 0.56, 0.44, 0.33))
    dust.addColorGradient(0.27, new Color4(0.61, 0.54, 0.44, 0.2))
    dust.addColorGradient(0.66, new Color4(0.58, 0.52, 0.43, 0.07))
    dust.addColorGradient(1, new Color4(0.58, 0.52, 0.43, 0))
    dust.updateSpeed = 1 / 60
    dust.manualEmitCount = 180
    dust.disposeOnStop = true
    // The scene also uses this texture for the regular cavern dust.
    dust.onAnimationEnd = () => { dust.particleTexture = null }
    dust.start()
}
