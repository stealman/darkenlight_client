<template>
    <div id="app" :class="{ 'picture-mode': pictureMode }" :data-hidden-hud="hiddenHud">
        <canvas id="renderCanvas" ref="canvas" class="renderer noselect game-session-canvas" :class="{ 'game-session-canvas--visible': gameSessionActive }"></canvas>
        <canvas ref="miniMapCanvas" id="miniMapCanvas" class="noselect game-session-canvas" :class="{ 'game-session-canvas--visible': gameHudActive }"></canvas>
        <canvas id="overlayCanvas" class="noselect game-session-canvas" :class="{ 'game-session-canvas--visible': gameHudActive }"></canvas>

        <div v-if="gameSessionActive && awakeningPrompt" class="awakening-prompt" :style="awakeningPromptStyle">
            <p v-if="awakeningPrompt === 'retry'" role="alert">{{ t('story.escapeMine.awakening.saveFailed') }}</p>
            <button type="button" class="dialog-button" autofocus @click="StoryManager.standUp()">
                <span class="ui-text-gradient--button-state">{{ t(awakeningPrompt === 'lying' ? 'story.escapeMine.awakening.standUp' : 'story.escapeMine.awakening.retrySave') }}</span>
            </button>
        </div>

        <div v-show="gameHudActive && !pictureMode" class="game-hud">
            <div class="hud-map-frame" aria-hidden="true"></div>
            <div class="minimap-details">
                <div v-if="gameHudActive && (settings.showFps ?? (myCharRef?.className === 'GM'))" id="minimap-fps">
                    <div>FPS {{ miniMapFps }}</div>
                    <div>{{ miniMapRenderStats }}</div>
                    <div>Unfreeze {{ miniMapUnfreezeCount }}</div>
                </div>
                <div v-if="activeQuest && settings.hud.quest" class="quest-tracker-panel">
                    <div class="quest-tracker-heading" @keydown.space.stop>
                        <button type="button" class="quest-tracker" :class="{ 'quest-tracker--objectives-unread': questObjectivesUnread }"
                            @click="toggleJournal(activeQuest.id)">
                            <span class="quest-star" aria-hidden="true">{{ QUEST_MARKER_STAR }}</span>
                            <span class="quest-tracker-title">{{ t(activeQuest.title) }}</span>
                        </button>
                        <button v-if="showObjectives" type="button" class="quest-tracker-toggle" aria-controls="tracked-objectives"
                            :aria-label="t('settings.hud.quest')" :aria-expanded="objectivesExpanded" @click="objectivesExpanded = !objectivesExpanded">
                            <i class="pi" :class="objectivesExpanded ? 'pi-chevron-up' : 'pi-chevron-down'" aria-hidden="true"></i>
                        </button>
                    </div>
                    <QuestObjectives v-if="showObjectives" v-show="objectivesExpanded" id="tracked-objectives"
                        :objectives="activeQuest.objectives" />
                </div>
                <div v-if="myCharRef?.className === 'GM' || myCharRef?.godmode" id="gm-system-buttons">
                    <button v-if="myCharRef.className === 'GM'" type="button" class="hud-settings-button" aria-label="Debug" @click="showDebug" v-html="getInspectSvg('icon-white', 'icon-inspect')"></button>
                    <button type="button" class="gm-panel-button dialog-button" @click="toggleGmPanel()"><span class="ui-text-gradient--button-state">{{ t(myCharRef.godmode ? 'app.godPanel' : 'app.gmPanel') }}</span></button>
                </div>
            </div>
            <div id="status-panels-host"></div>
            <PartyPanel v-if="gameSessionActive && settings.hud.party" />
            <div v-show="!gmPanelVisible" id="system-buttons">
                <button type="button" class="hud-settings-button" :aria-label="t('app.settings')" @click="showSettingsDialog()">
                    <img src="/images/icons/buttons/btn_settings.png" alt="" />
                </button>
            </div>

            <HudDock ref="hudDock" />
            <!-- Keep the same elements and bindings when changing the control profile. -->
            <Teleport v-if="hudDock" :to="hudDock.$el" :disabled="settings.deviceType === 'DESKTOP'">
                <div id="gui-buttons" :class="{
                    'quest-unread': questUnread && !questAnnouncement,
                    'objectives-unread': questObjectivesUnread && !questAnnouncement
                }">
                    <div class="gui-action-button" id="btn-backpack" data-click-sound @click="showInventoryDialog()">
                        <img class="action-icon" src="/images/icons/buttons/btn_backpack.png" alt="" />
                    </div>
                    <div class="gui-action-button" id="btn-character" data-click-sound @click="toggleCharacter">
                        <img class="action-icon" src="/images/icons/buttons/btn_char.png" alt="" />
                    </div>
                    <button id="btn-journal" type="button" class="gui-action-button" :aria-label="t('story.journal.title')"
                        aria-keyshortcuts="J" @click="toggleJournal()">
                        <span class="hud-menu-symbol"><img class="action-icon" src="/images/icons/buttons/btn_journal.png" alt="" /></span>
                    </button>
                </div>
            </Teleport>
            <Teleport v-if="hudDock" :to="hudDock.$el" :disabled="settings.deviceType !== 'DESKTOP'">
                <div id="action-buttons-1"></div>
            </Teleport>

            <label id="btn-action-stop" style="display: none; opacity: 0.65; position: absolute; width: 64px; height: 64px;" v-html="getStopActionSvg('icon-blue', 'icon-stop-action')" @pointerdown="AudioManager.playGuiButtonClick(); MyPlayer.stopActions()"></label>

            <div id="action-buttons-2" style="display: none;"></div>
            <div id="opportunity-action-buttons"></div>
        </div>

        <!-- Editable touch controls must be able to appear above the settings dialog. -->
        <div v-show="gameHudActive && !pictureMode">
            <TouchControllers v-if="gameHudActive" ref="touchControls" :settings-active="targetLockSettingsActive" />
            <label id="btn-target-lock" :class="{ 'target-lock--settings-active': targetLockSettingsActive }" style="display: none;" @pointerdown="TargetingManager.onPointerDown()" @pointerup="TargetingManager.onPointerUp()">
                <img id="icon-target-lock" src="/images/icons/buttons/btn_target_lock.png" alt="" />
            </label>

            <GmPanel id="gmPanel" v-if="gmPanelVisible" :godmode="myCharRef?.godmode" />
            <NpcDetailsDialog ref="npcDetailsDialog" />
            <BotDetailsDialog ref="botDetailsDialog" />

            <AreaAnnouncement v-if="gameHudActive" :quest-announcement="questAnnouncement"
                @skill-shown="AudioManager.playSkillUp()"
                @quest-shown="AudioManager.playNewQuest()" @quest-dismissed="StoryManager.dismissQuestAnnouncement()" />
            <OnScreenMessages />
        </div>
    </div>

    <MenuAtmosphere v-if="gameLoading || displayLoginDialog || displayGuestCharacterCreationDialog || displayAccountCharacterNameDialog" />

    <div class="dialog-backdrop login-screen-backdrop loading-dialog-backdrop" v-if="gameLoading">
        <div class="dialog-window adaptive">
            <DialogFrame />
            <div class="dialog-surface">
                <div class="dialog-header"><span class="ui-text-gradient">{{ t('common.loading') }}</span></div>
                <div class="dialog-content dialog-content--modal loading-dialog-content">
                    <div class="loading-dialog-phase">{{ t(loadingPhaseKey) }}</div>
                    <div class="loading-progress-track" role="progressbar" :aria-valuenow="loadingProgress" aria-valuemin="0" aria-valuemax="100">
                        <div class="loading-progress-fill" :style="{ width: `${loadingProgress}%` }"></div>
                    </div>
                    <div class="loading-progress-value">{{ loadingProgress }} %</div>
                </div>
            </div>
        </div>
    </div>

    <Transition name="game-dialog-fade">
        <LocalCharactersDialog v-if="displayLoginDialog" @enter="requestGameEntryFullscreen" @start="startLocalCharacter" />
    </Transition>

    <Transition name="game-dialog-fade">
        <GuestCharacterCreationDialog
            v-if="displayGuestCharacterCreationDialog"
            :name="pendingGuestCharacterName"
            @create="createGuestCharacter"
            @back="returnToLoginFromGuestCharacterCreation"
        />
    </Transition>

    <Transition name="game-dialog-fade">
        <AccountCharacterNameDialog
            v-if="displayAccountCharacterNameDialog"
            :error="accountCharacterNameError"
            :initial-name="pendingGuestCharacterName"
            :claim-class-name="accountCharacterNameClaimClass"
            @submit="checkAccountCharacterName"
            @claim="claimGuestCharacter"
            @cancel-claim="cancelGuestCharacterClaim"
            @input="accountCharacterNameError = ''"
            @back="returnToLoginFromAccountCharacterName"
        />
    </Transition>

    <SettingsDialog
        ref="settingsDialog"
        v-show="displaySettingsDialog"
        :visible="displaySettingsDialog"
        @close="displaySettingsDialog = false"
        @close-with-restart-prompt="closeSettingsWithRestartPrompt"
        @touch-coltrols-changed="touchControlsChanged"
        @logout="logout"
        @device-type-selected="deviceTypeChanged"
        @toggle-fullscreen="toggleFullscreen"
        @target-lock-settings-active="targetLockSettingsActive = $event"
    />

    <InventoryDialog ref="inventoryDialog" v-show="displayInventoryDialog" @close="displayInventoryDialog = false" />
    <CharacterDialog ref="characterDialog" v-show="characterWindow === 'character'" @close="closeCharacterDialog"
        @open-bestiary="openBestiary" />
    <PartyMemberDialog v-if="inspectedMember" :member="inspectedMember" @close="inspectedMember = null" />
    <JournalDialog v-if="characterWindow && characterWindow !== 'character'" :target="characterWindow" @close="characterWindow = null" />
    <CraftingDialog v-if="displayCraftingDialog" ref="craftingDialog" @close="onCloseCraftingMenu" />
    <CampfireWaitDialog v-if="campfireWait" :fire="campfireWait" @close="campfireWait = null" />
    <TeleportDialog v-if="gameSessionActive && teleportPrompt" :key="teleportPrompt.requestId" :area="teleportPrompt.area"
        :warning="teleportPrompt.warning" @reply="(enter, remember) => MyPlayer.answerTeleport(enter, remember)" />
    <NpcUseDialog ref="npcUseDialog" v-show="npcUseDialogActive" :active="npcUseDialogActive" @close="displayNpcUseDialog = false" />
    <ConversationDialog v-if="gameSessionActive && conversation" :page="conversation" :busy="awaitingReply"
        @reply="StoryManager.replyToConversation($event)" />
    <GameDialog v-if="gameSessionActive && passageRestriction" window-class="adaptive" content-class="dialog-content--modal"
        role="dialog" aria-modal="true" aria-labelledby="story-passage-title" @close="passageRestriction = null">
        <template #header><span id="story-passage-title" class="ui-text-gradient">{{ t(`story.actOne.${passageRestriction}.title`) }}</span></template>
        <p>{{ t(`story.actOne.${passageRestriction}.notice`) }}</p>
        <button type="button" class="dialog-button" @click="passageRestriction = null">
            <span class="ui-text-gradient--button-state">{{ t('common.close') }}</span>
        </button>
    </GameDialog>
    <SignpostView v-if="gameHudActive && !pictureMode && !isDead && signpostEntries.length" />
    <ContainerDialog v-show="displayContainerDialog" :visible="displayContainerDialog" @close="displayContainerDialog = false" />

    <GameDialog v-if="gameSessionActive && isDead" backdrop-class="death-dialog-backdrop dialog-backdrop--foreground" window-class="adaptive"
        content-class="death-dialog-content" :close-on-backdrop="false" :close-on-escape="false">
        <template #header>
            <span class="ui-text-gradient ui-text-gradient--accent" style="--ui-text-gradient-accent: var(--ui-danger)">{{ t('death.title') }}</span>
        </template>
        <template v-if="restartStarterMineOnDeath">
            <div class="death-dialog-message">{{ t('story.escapeMine.failedAttempt.description') }}</div>
            <div class="dialog-actions death-dialog-actions">
                <button type="button" class="dialog-button" @click="restartStarterMine()"><span class="ui-text-gradient--button-state">{{ t('story.escapeMine.failedAttempt.startOver') }}</span></button>
                <button type="button" class="dialog-button" @click="logout()"><span class="ui-text-gradient--button-state">{{ t('story.escapeMine.failedAttempt.leave') }}</span></button>
            </div>
        </template>
        <template v-else>
            <div class="death-dialog-message">{{ t('death.description') }}</div>
            <div class="dialog-actions death-dialog-actions">
                <button type="button" class="dialog-button" :disabled="respawnDelayRemaining > 0" @click="MyPlayer.requestRespawn()"><span class="ui-text-gradient--button-state">{{ t('death.respawn') }}</span></button>
            </div>
            <div class="death-dialog-countdown">
                {{ respawnDelayRemaining > 0
                    ? t('death.respawnLocked', { seconds: respawnDelayRemaining })
                    : t('death.autoRespawn', { seconds: autoRespawnRemaining }) }}
            </div>
        </template>
    </GameDialog>

    <Transition name="world-loading">
        <GameDialog v-if="gameSessionActive && worldLoading && !displayErrorDialog"
            backdrop-id="world-loading" backdrop-class="world-loading-backdrop" :data-loading-area="worldLoadingArea?.key" window-class="adaptive"
            content-class="loading-dialog-content" :close-on-backdrop="false" :close-on-escape="false" role="status">
            <div class="loading-dialog-phase">{{ t('app.loadingWorld') }}</div>
            <template #overlay>
                <div v-if="worldLoadingArea?.name" class="ui-area-title">
                    <span class="ui-text-gradient ui-text-gradient--no-shadow">{{ worldLoadingArea.name }}</span>
                </div>
            </template>
        </GameDialog>
    </Transition>

    <div class="dialog-backdrop death-dialog-backdrop" v-if="gmDeleteConfirmationVisible" data-click-sound="self" @click.self="GMManager.closeDeleteConfirmation()">
        <div class="dialog-window adaptive">
            <DialogFrame />
            <div class="dialog-surface">
                <div class="dialog-header text-warning"><span class="ui-text-gradient ui-text-gradient--accent" style="--ui-text-gradient-accent: var(--ui-danger)">{{ gmDeleteConfirmationTitle }}</span></div>
                <div class="dialog-content dialog-content--modal">
                    <div>{{ gmDeleteConfirmationMessage }}</div>
                    <div class="dialog-actions dialog-actions--spaced">
                        <button class="dialog-button" @click="GMManager.confirmDelete()"><span class="ui-text-gradient--button-state">Smazat</span></button>
                        <button class="dialog-button" @click="GMManager.closeDeleteConfirmation()"><span class="ui-text-gradient--button-state">Zavřít</span></button>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <div class="dialog-backdrop" v-if="displayRestartPrompt" data-click-sound="self" @click.self="displayRestartPrompt = false">
        <div class="dialog-window adaptive">
            <DialogFrame />
            <div class="dialog-surface">
                <div class="dialog-header"><span class="ui-text-gradient">{{ t('app.restartGame') }}</span></div>
                <div class="dialog-content dialog-content--modal">
                    {{ t('app.restartPrompt') }}
                    <div class="dialog-actions dialog-actions--spaced">
                        <button class="dialog-button" @click="reloadPage"><span class="ui-text-gradient--button-state">{{ t('common.restart') }}</span></button>
                        <button class="dialog-button" @click="displayRestartPrompt = false"><span class="ui-text-gradient--button-state">{{ t('common.later') }}</span></button>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <div v-if="displayErrorDialog" class="dialog-backdrop inventory-dialog-backdrop dialog-backdrop--foreground">
        <div class="dialog-window adaptive">
            <DialogFrame />
            <div class="dialog-surface">
                <div class="dialog-header text-warning"><span class="ui-text-gradient ui-text-gradient--accent" style="--ui-text-gradient-accent: var(--ui-danger)">{{ t('app.errorTitle') }}</span></div>
                <div class="dialog-content dialog-content--modal" style="text-align: center;">
                    <div>{{ errorDialogMessage }}</div>

                    <div v-if="errorDialogCanRestart" style="margin-top: 5vh;">{{ t('app.errorRestartQuestion') }}</div>
                    <div class="dialog-actions dialog-actions--spaced">
                        <button v-if="errorDialogCanRestart" class="dialog-button" @click="reloadPage"><span class="ui-text-gradient--button-state">{{ t('common.restart') }}</span></button>
                        <button class="dialog-button" @click="closeErrorDialog"><span class="ui-text-gradient--button-state">{{ t('common.close') }}</span></button>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <PwaControls :visible="displayLoginDialog && !gameLoading" />
</template>

<script setup lang="ts">
import DialogFrame from '@/vue/views/DialogFrame.vue'
import AreaAnnouncement from '@/vue/views/AreaAnnouncement.vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Renderer } from './babylon/scene/renderer'
import { GameManager } from '@/GameManager'
import GmPanel from '@/vue/views/gm/GmPanel.vue'
import NpcDetailsDialog from '@/vue/views/gm/NpcDetailsDialog.vue'
import BotDetailsDialog from '@/vue/views/gm/BotDetailsDialog.vue'
import { GMManager } from '@/gm/GM'
import TouchControllers from '@/vue/views/touchControllers.vue'
import { WorldRenderer } from '@/babylon/world/worldRenderer'
import { Connector } from '@/network/connector'
import MenuAtmosphere from '@/vue/views/MenuAtmosphere.vue'
import LocalCharactersDialog from '@/vue/views/LocalCharactersDialog.vue'
import type {CharacterProfile} from '@/local/saveStore'
import GameDialog from '@/vue/views/GameDialog.vue'
import {worldLoading, worldLoadingArea} from '@/gui/worldLoading'
import {characterGameMode} from '@/local/workerProtocol'
import {initializeLocalGameLifecycle} from '@/local/lifecycle'
import GuestCharacterCreationDialog from '@/vue/views/guestCharacterCreationDialog.vue'
import AccountCharacterNameDialog from '@/vue/views/accountCharacterNameDialog.vue'
import SettingsDialog from '@/vue/views/settingsDialog.vue'
import HudDock from '@/vue/views/HudDock.vue'
import InventoryDialog from '@/vue/views/inventory/inventoryDialog.vue'
import CharacterDialog from '@/vue/views/character/CharacterDialog.vue'
import JournalDialog, {type JournalTarget} from '@/vue/views/character/JournalDialog.vue'
import QuestObjectives from '@/vue/views/character/QuestObjectives.vue'
import CraftingDialog from '@/vue/views/crafting/craftingDialog.vue'
import CampfireWaitDialog from '@/vue/views/CampfireWaitDialog.vue'
import TeleportDialog from '@/vue/views/TeleportDialog.vue'
import NpcUseDialog from '@/vue/views/npc/NpcUseDialog.vue'
import ConversationDialog from '@/vue/views/npc/ConversationDialog.vue'
import ContainerDialog from '@/vue/views/container/ContainerDialog.vue'
import { ContainerManager } from '@/data/containerManager'
import OnScreenMessages from '@/vue/views/onScreenMessages.vue'
import PwaControls from '@/vue/views/PwaControls.vue'
import { Controller } from '@/controlls/controller'
import { getInspectSvg, getStopActionSvg } from '@/vue/icons/icons'
import { Settings } from '@/settings/settings'
import { TargetingManager } from '@/gui/targettingManager'
import { actionButtonIndexForKey } from '@/gui/actionButtonsManager'
import { GuiButtonsManager } from '@/gui/guiButtonsManager'
import { SignpostReader } from '@/gui/signpostReader'
import SignpostView from '@/vue/views/SignpostView.vue'
import { MyPlayer } from '@/data/myPlayer'
import { NpcInteractionManager } from '@/data/npcInteractionManager'
import { AudioManager } from '@/babylon/audio/audioManager'
import { useI18n } from '@/i18n'
import PartyPanel from '@/vue/views/PartyPanel.vue'
import PartyMemberDialog from '@/vue/views/PartyMemberDialog.vue'
import {PartyManager} from '@/data/partyManager'
import { miniMapFps, miniMapRenderStats, miniMapUnfreezeCount } from '@/utils/minimap'
import { StoryManager } from '@/data/storyManager'
import { QUEST_MARKER_STAR } from '@/gui/questMarkers'
import { WorldAreaManager } from '@/data/worldAreaManager'

const canvas = ref<HTMLCanvasElement | null>(null)
const miniMapCanvas = ref<HTMLCanvasElement | null>(null)
const gmPanelVisible = GMManager.gmPanelVisible
const pictureMode = GMManager.pictureMode
watch(worldLoading, loading => {
    if (loading) GMManager.setPictureMode(false)
})
const gmDeleteConfirmationVisible = GMManager.deleteConfirmationVisible
const gmDeleteConfirmationTitle = GMManager.deleteConfirmationTitle
const gmDeleteConfirmationMessage = GMManager.deleteConfirmationMessage
const myCharRef = MyPlayer.myCharRef
const isDead = MyPlayer.isDead
const restartStarterMineOnDeath = MyPlayer.restartStarterMineOnDeath
const deathDialogTime = ref(Date.now())
const respawnDelayRemaining = computed(() => Math.max(0, Math.ceil((MyPlayer.respawnAvailableAt.value - deathDialogTime.value) / 1000)))
const autoRespawnRemaining = computed(() => Math.max(0, Math.ceil((MyPlayer.autoRespawnAt.value - deathDialogTime.value) / 1000)))
let deathDialogTimer: number | null = null
let localCharacterProfile: CharacterProfile | undefined
let endingSession = false
let touchControlsLayoutTimeout: number | null = null

const gameLoading = ref(true)
const displayLoginDialog = ref(false)
const displayGuestCharacterCreationDialog = ref(false)
const displayAccountCharacterNameDialog = ref(false)
const pendingGuestCharacterName = ref('')
const accountCharacterNameError = ref('')
const accountCharacterNameClaimClass = ref<string | null>(null)
const creatingAccountCharacter = ref(false)
const displayErrorDialog = ref(false)
const errorDialogMessage = ref('')
const errorDialogCanRestart = ref(false)
const loginRequestSentFlag = ref(false)
const gameSessionActive = ref(false)
const gameHudActive = computed(() => gameSessionActive.value && !StoryManager.blocked.value)
const settings = ref(Settings)
const hiddenHud = computed(() => gameHudActive.value
    ? Object.entries(settings.value.hud).filter(([, visible]) => !visible).map(([key]) => key).join(' ')
    : undefined)
watch(gameHudActive, active => {
    if (!active) return
    WorldAreaManager.resetLocation()
    const {x, z} = MyPlayer.myChar.pos
    WorldAreaManager.updateLocation(MyPlayer.worldId, x, z)
}, {flush: 'sync'})
const awakeningPrompt = StoryManager.prompt
const awakeningPromptStyle = StoryManager.promptStyle
const {activeQuest, questAnnouncement, questUnread, questObjectivesUnread, conversation, awaitingReply, passageRestriction} = StoryManager
const loadingPhaseKey = ref('app.loadingPreparing')
const loadingProgress = ref(5)

const displaySettingsDialog = ref(false)
const targetLockSettingsActive = ref(false)
const displayRestartPrompt = ref(false)

const displayInventoryDialog = ref(false)
const inspectedMember = PartyManager.inspectedMember
const characterWindow = ref<'character' | JournalTarget | null>(null)
const showObjectives = computed(() => settings.value.deviceType === 'DESKTOP' && !!activeQuest.value?.objectives.length)
const objectivesExpanded = ref(true)
watch(() => activeQuest.value?.id, () => { objectivesExpanded.value = true })
const displayCraftingDialog = ref(false)
const campfireWait = MyPlayer.campfireWait
const teleportPrompt = MyPlayer.teleportPrompt
const displayNpcUseDialog = ref(false)
const npcUseDialogActive = computed(() => displayNpcUseDialog.value && !worldLoading.value)
const displayContainerDialog = ref(false)
const signpostEntries = SignpostReader.entries
const autoLoginTemporarilyDisabled = true

const hudDock = ref<InstanceType<typeof HudDock>>()
const touchControls = ref()
const settingsDialog = ref()
const loginDialog = ref()
const inventoryDialog = ref()
const characterDialog = ref<InstanceType<typeof CharacterDialog>>()
const craftingDialog = ref()
const npcUseDialog = ref()
const npcDetailsDialog = ref()
const botDetailsDialog = ref()
const { t, locale } = useI18n()
watch(locale, () => GuiButtonsManager.refreshOpportunityLabels())

const closeGameplayDialogs = () => {
    campfireWait.value = null
    SignpostReader.close()
    GMManager.closeDeleteConfirmation()
    targetLockSettingsActive.value = false
    displaySettingsDialog.value = false
    displayRestartPrompt.value = false
    displayInventoryDialog.value = false
    inspectedMember.value = null
    characterWindow.value = null
    displayCraftingDialog.value = false
    displayNpcUseDialog.value = false
    displayContainerDialog.value = false
    ContainerManager.close()
    gmPanelVisible.value = false
    inventoryDialog.value?.forceClose?.()
}

const onGameStarted = async () => {
    displayLoginDialog.value = false
    displayGuestCharacterCreationDialog.value = false
    displayAccountCharacterNameDialog.value = false
    accountCharacterNameClaimClass.value = null
    loadingProgress.value = 100
    syncAppViewportSize()
    gameLoading.value = false
    gameSessionActive.value = true
    StoryManager.startAwakening(Renderer.scene)
    loginRequestSentFlag.value = true
    await nextTick()
    if (GameManager.onResize()) WorldRenderer.lastPos = null
}

const onLoginFailed = () => {
    gameLoading.value = false
    gameSessionActive.value = false
    loginRequestSentFlag.value = false
    displayGuestCharacterCreationDialog.value = false
    displayAccountCharacterNameDialog.value = false
    accountCharacterNameClaimClass.value = null
    creatingAccountCharacter.value = false
    displayLoginDialog.value = true
}

const onLoginError = (event: Event) => {
    const message = (event as CustomEvent<{message?: string}>).detail?.message
    showErrorDialog(message || t('login.missingCredentials'))
}

const onApplicationError = (event: Event) => {
    const message = (event as CustomEvent<{message?: string}>).detail?.message
    showErrorDialog(message || t('app.errorTitle'), true)
}

const showErrorDialog = (message: string, canRestart: boolean = false) => {
    errorDialogMessage.value = message
    errorDialogCanRestart.value = canRestart
    displayErrorDialog.value = true
}

const closeErrorDialog = () => {
    displayErrorDialog.value = false
    errorDialogMessage.value = ''
    errorDialogCanRestart.value = false
}

const startLocalCharacter = async (profile: CharacterProfile) => {
    localCharacterProfile = profile
    loginRequestStarted()
    try {
        // Unmount previews before disposing their scene.
        await nextTick()
        const connection = Connector.initialize(characterGameMode(profile), profile)
        if (Renderer.menuPreviewSceneUsed) {
            // The worker only sends world data after the login request. Build
            // the clean gameplay scene while it prepares the simulation.
            const [runtime, renderer] = await Promise.allSettled([connection, Renderer.gameStopped()])
            if (renderer.status === 'rejected') {
                await Connector.closeConnection().catch(console.error)
                throw renderer.reason
            }
            if (runtime.status === 'rejected') throw runtime.reason
        } else {
            await connection
        }
        Connector.sendLoginRequest('', '', profile.name)
    } catch (error) {
        onLoginFailed()
        showErrorDialog(String(error))
    }
}

const requestGameEntryFullscreen = () => {
    if (Settings.touchEnabled || Settings.deviceType !== 'DESKTOP') requestFullscreen()
}

const loginRequestStarted = () => {
    loadingPhaseKey.value = 'app.loadingConnecting'
    loadingProgress.value = 20
    gameLoading.value = true
    displayLoginDialog.value = false
}

const onGuestCharacterNameCheck = (event: Event) => {
    const detail = (event as CustomEvent<{name?: string, exists?: boolean}>).detail
    if (!detail?.name || typeof detail.exists !== 'boolean') {
        return
    }

    if (detail.exists) {
        Connector.sendLoginRequest(undefined, undefined, detail.name)
        loginRequestSent()
        return
    }

    pendingGuestCharacterName.value = detail.name
    gameLoading.value = false
    displayGuestCharacterCreationDialog.value = true
}

const onAccountCharacterSetupRequired = () => {
    gameLoading.value = false
    displayLoginDialog.value = false
    displayGuestCharacterCreationDialog.value = false
    displayAccountCharacterNameDialog.value = true
    pendingGuestCharacterName.value = ''
    accountCharacterNameError.value = ''
    accountCharacterNameClaimClass.value = null
    creatingAccountCharacter.value = true
}

const checkAccountCharacterName = (name: string) => {
    accountCharacterNameError.value = ''
    accountCharacterNameClaimClass.value = null
    Connector.checkAccountCharacterName(name)
}

const claimGuestCharacter = (name: string) => {
    if (!name) {
        return
    }
    Connector.claimGuestCharacter(name)
    loginRequestSent()
}

const cancelGuestCharacterClaim = () => {
    accountCharacterNameClaimClass.value = null
    accountCharacterNameError.value = ''
}

const onAccountCharacterNameCheck = (event: Event) => {
    const detail = (event as CustomEvent<{name?: string, exists?: boolean, message?: string, claimable?: boolean, className?: string}>).detail
    if (!detail?.name || typeof detail.exists !== 'boolean') {
        return
    }

    if (detail.message) {
        gameLoading.value = false
        displayGuestCharacterCreationDialog.value = false
        displayAccountCharacterNameDialog.value = true
        accountCharacterNameClaimClass.value = null
        accountCharacterNameError.value = detail.message
        return
    }

    if (detail.claimable) {
        gameLoading.value = false
        displayGuestCharacterCreationDialog.value = false
        displayAccountCharacterNameDialog.value = true
        pendingGuestCharacterName.value = detail.name
        accountCharacterNameError.value = ''
        accountCharacterNameClaimClass.value = detail.className || ''
        return
    }

    if (detail.exists) {
        gameLoading.value = false
        displayGuestCharacterCreationDialog.value = false
        displayAccountCharacterNameDialog.value = true
        accountCharacterNameClaimClass.value = null
        accountCharacterNameError.value = t('login.accountCharacterNameTaken')
        return
    }

    pendingGuestCharacterName.value = detail.name
    accountCharacterNameError.value = ''
    accountCharacterNameClaimClass.value = null
    displayAccountCharacterNameDialog.value = false
    displayGuestCharacterCreationDialog.value = true
}

const createGuestCharacter = (classKey: 'FIGHTER' | 'MYSTIC', gender: 'M' | 'F') => {
    if (!pendingGuestCharacterName.value) {
        return
    }
    if (creatingAccountCharacter.value) {
        Connector.createAccountCharacter(pendingGuestCharacterName.value, classKey, gender)
    } else {
        Connector.createGuestCharacter(pendingGuestCharacterName.value, classKey, gender)
    }
    loginRequestSent()
}

const returnToLoginFromGuestCharacterCreation = () => {
    displayGuestCharacterCreationDialog.value = false
    if (creatingAccountCharacter.value) {
        displayAccountCharacterNameDialog.value = true
        return
    }
    displayLoginDialog.value = true
}

const returnToLoginFromAccountCharacterName = () => {
    displayAccountCharacterNameDialog.value = false
    accountCharacterNameError.value = ''
    accountCharacterNameClaimClass.value = null
    pendingGuestCharacterName.value = ''
    creatingAccountCharacter.value = false
    displayLoginDialog.value = true
}

const onSessionEnded = () => {
    void logout()
}

const onLoadingProgress = (event: Event) => {
    const detail = (event as CustomEvent<{ progress: number, phaseKey: string }>).detail
    if (!detail || !Number.isFinite(detail.progress)) {
        return
    }
    loadingProgress.value = Math.max(0, Math.min(100, Math.round(detail.progress)))
    loadingPhaseKey.value = detail.phaseKey
}

const scheduleTouchControlsLayout = () => {
    if (touchControlsLayoutTimeout !== null) {
        window.clearTimeout(touchControlsLayoutTimeout)
    }

    touchControlsLayoutTimeout = window.setTimeout(() => {
        touchControlsLayoutTimeout = null
        syncAppViewportSize()
        if (GameManager.started) {
            if (GameManager.onResize()) WorldRenderer.lastPos = null
        }
        if (Settings.isPhoneOrTablet()) {
            touchControls.value?.updateFromSettings?.()
        }
    }, 180)
}

const syncAppViewportSize = () => {
    const viewport = window.visualViewport
    const useVisualViewport = Settings.isPhoneOrTablet()
    const viewportWidth = Math.round(useVisualViewport ? (viewport?.width || window.innerWidth) : window.innerWidth)
    const viewportHeight = Math.round(useVisualViewport ? (viewport?.height || window.innerHeight) : window.innerHeight)
    const viewportTop = Math.round(useVisualViewport ? (viewport?.offsetTop || 0) : 0)
    const wrapper = document.getElementById('appWrapper')
    const app = document.getElementById('app')

    document.documentElement.style.setProperty('--app-viewport-height', `${viewportHeight}px`)
    document.documentElement.style.setProperty('--app-viewport-top', `${viewportTop}px`)
    document.documentElement.style.setProperty('--login-viewport-top-inset', `${Math.round(viewportHeight * 0.01)}px`)
    document.documentElement.style.setProperty('--login-viewport-bottom-inset', `${Math.round(viewportHeight * 0.04)}px`)

    if (wrapper) {
        wrapper.style.width = viewportWidth + 'px'
        wrapper.style.height = viewportHeight + 'px'
    }
    if (app) {
        app.style.width = viewportWidth + 'px'
        app.style.height = viewportHeight + 'px'
    }
}

watch(GMManager.npcDetailsDialogOpenRequested, (openRequested) => {
    if (!openRequested) {
        return
    }
    GMManager.npcDetailsDialogOpenRequested.value = false
    npcDetailsDialog.value?.openDialog()
})

watch(GMManager.botDetailsDialogOpenRequested, (openRequested) => {
    if (!openRequested) {
        return
    }
    GMManager.botDetailsDialogOpenRequested.value = false
    botDetailsDialog.value?.openDialog()
})

watch(isDead, (dead) => {
    if (!dead) {
        if (deathDialogTimer !== null) {
            window.clearInterval(deathDialogTimer)
            deathDialogTimer = null
        }
        return
    }
    SignpostReader.close()
    if (!restartStarterMineOnDeath.value) {
        deathDialogTime.value = Date.now()
        deathDialogTimer = window.setInterval(() => deathDialogTime.value = Date.now(), 250)
    }
    campfireWait.value = null
    displaySettingsDialog.value = false
    displayRestartPrompt.value = false
    displayInventoryDialog.value = false
    inspectedMember.value = null
    characterWindow.value = null
    displayCraftingDialog.value = false
    displayNpcUseDialog.value = false
    displayContainerDialog.value = false
    ContainerManager.close()
    gmPanelVisible.value = false
    inventoryDialog.value?.forceClose?.()
})

onMounted(async () => {
    window.onerror = function (errorMsg, url, lineNumber) {
        console.log(`Error: ${errorMsg} Script: ${url} Line: ${lineNumber}`)
    }

    syncAppViewportSize()

    window.addEventListener('resize', resizeEventHandler)
    window.addEventListener('orientationchange', scheduleTouchControlsLayout)
    document.addEventListener('fullscreenchange', scheduleTouchControlsLayout)
    window.visualViewport?.addEventListener('resize', scheduleTouchControlsLayout)
    window.visualViewport?.addEventListener('resize', syncAppViewportSize)
    window.visualViewport?.addEventListener('scroll', syncAppViewportSize)
    window.addEventListener('ui:open-inventory', onOpenInventoryHotkey)
    window.addEventListener('ui:open-character', onOpenCharacterHotkey)
    window.addEventListener('ui:open-crafting', onOpenCraftingMenu as EventListener)
    window.addEventListener('ui:open-npc-use', onOpenNpcUseMenu as EventListener)
    window.addEventListener('ui:open-container', onOpenContainer)
    window.addEventListener('ui:inventory-updated', onInventoryUpdated as EventListener)
      window.addEventListener('game:started', onGameStarted)
      window.addEventListener('game:login-error', onLoginError as EventListener)
      window.addEventListener('game:application-error', onApplicationError as EventListener)
    window.addEventListener('game:login-failed', onLoginFailed)
    window.addEventListener('game:guest-character-name-check', onGuestCharacterNameCheck as EventListener)
    window.addEventListener('game:account-character-setup-required', onAccountCharacterSetupRequired)
    window.addEventListener('game:account-character-name-check', onAccountCharacterNameCheck as EventListener)
    window.addEventListener('game:session-ended', onSessionEnded)
    window.addEventListener('game:loading-progress', onLoadingProgress)
    window.addEventListener('contextmenu', onGameContextMenu, true)
    window.addEventListener('keydown', preventBrowserActionKeys, true)
    document.addEventListener('click', onGuiClick, true)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('keyup', onKeyUp)
    await nextTick()

    if (document.getElementById('renderCanvas')) {
        console.log('INIT GAME', Date.now())
        try {
            await initializeLocalGameLifecycle()
            await GameManager.prepareGame(document.getElementById('renderCanvas') as HTMLCanvasElement)
        } catch (error) {
            gameLoading.value = false
            window.dispatchEvent(new CustomEvent('game:application-error', {detail: {message: String(error)}}))
            return
        }
        console.log('GAME INITIALIZED', Date.now())

        gameLoading.value = false
        displayLoginDialog.value = true


    }
})

onUnmounted(() => {
    if (deathDialogTimer !== null) window.clearInterval(deathDialogTimer)
    if (touchControlsLayoutTimeout !== null) window.clearTimeout(touchControlsLayoutTimeout)
    window.removeEventListener('resize', resizeEventHandler)
    window.removeEventListener('orientationchange', scheduleTouchControlsLayout)
    document.removeEventListener('fullscreenchange', scheduleTouchControlsLayout)
    window.visualViewport?.removeEventListener('resize', scheduleTouchControlsLayout)
    window.visualViewport?.removeEventListener('resize', syncAppViewportSize)
    window.visualViewport?.removeEventListener('scroll', syncAppViewportSize)
    window.removeEventListener('ui:open-inventory', onOpenInventoryHotkey)
    window.removeEventListener('ui:open-character', onOpenCharacterHotkey)
    window.removeEventListener('ui:open-crafting', onOpenCraftingMenu as EventListener)
    window.removeEventListener('ui:open-npc-use', onOpenNpcUseMenu as EventListener)
    window.removeEventListener('ui:open-container', onOpenContainer)
    window.removeEventListener('ui:inventory-updated', onInventoryUpdated as EventListener)
      window.removeEventListener('game:started', onGameStarted)
      window.removeEventListener('game:login-error', onLoginError as EventListener)
      window.removeEventListener('game:application-error', onApplicationError as EventListener)
    window.removeEventListener('game:login-failed', onLoginFailed)
    window.removeEventListener('game:guest-character-name-check', onGuestCharacterNameCheck as EventListener)
    window.removeEventListener('game:account-character-setup-required', onAccountCharacterSetupRequired)
    window.removeEventListener('game:account-character-name-check', onAccountCharacterNameCheck as EventListener)
    window.removeEventListener('game:session-ended', onSessionEnded)
    window.removeEventListener('game:loading-progress', onLoadingProgress)
    window.removeEventListener('contextmenu', onGameContextMenu, true)
    window.removeEventListener('keydown', preventBrowserActionKeys, true)
    document.removeEventListener('click', onGuiClick, true)
    document.removeEventListener('keydown', onKeyDown)
    document.removeEventListener('keyup', onKeyUp)
})

// Reserve F1–F10 even when a dialog consumes the event or gameplay input is blocked.
const preventBrowserActionKeys = (event: KeyboardEvent) => {
    if (gameSessionActive.value && actionButtonIndexForKey(event.key) !== null) event.preventDefault()
}

const onKeyDown = (event: KeyboardEvent) => {
    if (pictureMode.value && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        GMManager.setPictureMode(false)
        return
    }
    if (StoryManager.blocked.value || StoryManager.interactionBlocked.value) return
    if (event.key === 'F11' || (event.altKey && event.key === 'Enter')) {
        event.preventDefault()
        void Renderer.toggleFullscreen()
        return
    }
    if (worldLoading.value || pictureMode.value || campfireWait.value) return
    if (signpostEntries.value.length) {
        if (event.key === 'Escape') SignpostReader.close()
        event.preventDefault()
        return
    }
    if (event.key === 'Escape' && gmPanelVisible.value) {
        if (event.repeat || event.defaultPrevented) return
        // Dialogs handle Escape themselves after this document listener.
        const dialogOpen = Array.from(document.querySelectorAll<HTMLElement>('.dialog-backdrop'))
            .some(dialog => dialog.getClientRects().length > 0)
        if (dialogOpen) return
        const target = event.target as HTMLElement | null
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target?.isContentEditable) {
            target.blur()
            return
        }
        if (!MyPlayer.activeAction && !TargetingManager.selectedTarget && !MyPlayer.powerStrikeQueued && !MyPlayer.preciseShotQueued) {
            event.preventDefault()
            event.stopPropagation()
            GMManager.onEscape()
            return
        }
    }
    if (event.key === 'Escape') {
        if (event.repeat || event.defaultPrevented) return
        const target = event.target as HTMLElement | null
        const editing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
            || target instanceof HTMLSelectElement || target?.isContentEditable
        const dialogOpen = Array.from(document.querySelectorAll<HTMLElement>('.dialog-backdrop'))
            .some(dialog => dialog.getClientRects().length > 0)
        const actionActive = MyPlayer.activeAction || TargetingManager.selectedTarget
            || MyPlayer.powerStrikeQueued || MyPlayer.preciseShotQueued
            || MyPlayer.myChar?.autoAttackTarget || MyPlayer.myChar?.getMoveAngle() != null
        if (gameSessionActive.value && !isDead.value && !editing && !dialogOpen && !gmPanelVisible.value && !actionActive) {
            // Let the remaining key handlers consume Escape before opening settings.
            window.setTimeout(() => {
                if (!event.defaultPrevented && gameSessionActive.value && !isDead.value) {
                    AudioManager.playGuiButtonClick()
                    showSettingsDialog()
                }
            }, 0)
            return
        }
    }
    if (gameSessionActive.value) Controller.processKeydown(event)
}

const onKeyUp = (event: KeyboardEvent) => {
    if (gameSessionActive.value) Controller.processKeyup(event)
}

// Capture once, before .stop handlers, tab changes and dialog unmounts.
// A label forwards a click to its input, so only listen for the latter.
const onGuiClick = (event: MouseEvent) => {
    if (!gameSessionActive.value && !displayErrorDialog.value) return
    if (event.button !== 0 || !(event.target instanceof Element)) return
    const control = event.target.closest<HTMLElement>(
        'button, summary, input[type="checkbox"], input[type="radio"], .dialog-window [role="button"], [data-click-sound]'
    )
    if (!control || control.matches(':disabled, [aria-disabled="true"]')) return
    const mode = control.dataset.clickSound
    if (mode === 'manual' || (mode === 'self' && event.target !== control)) return
    if (control.matches('.tab-item.active, .npc-use-tab.selected, .npc-trainer-tab.selected, .bank-mode-button.selected')) return
    AudioManager.playGuiButtonClick()
}

const onGameContextMenu = (event: MouseEvent) => {
    if (gameSessionActive.value) event.preventDefault()
}

const loginRequestSent = () => {
    loadingPhaseKey.value = 'app.loadingConnecting'
    loadingProgress.value = 20
    gameLoading.value = true
    if (Settings.deviceType !== 'DESKTOP') {
        requestFullscreen()
    }
    displayLoginDialog.value = false
    displayGuestCharacterCreationDialog.value = false
    displayAccountCharacterNameDialog.value = false
    accountCharacterNameClaimClass.value = null
}

const showSettingsDialog = () => {
    if (isDead.value) {
        return
    }
    displaySettingsDialog.value = true
}

const showInventoryDialog = () => {
    if (isDead.value) {
        return
    }
    displayInventoryDialog.value = true
    nextTick(() => {
        inventoryDialog.value?.openDialog()
    })
}

const closeCharacterDialog = () => {
    if (characterWindow.value === 'character') characterWindow.value = null
}

const toggleCharacter = () => {
    if (isDead.value) return
    characterWindow.value = characterWindow.value === 'character' ? null : 'character'
    if (characterWindow.value === 'character') characterDialog.value?.openDialog()
}

const toggleJournal = (questId?: string) => {
    if (isDead.value) return
    characterWindow.value = characterWindow.value && characterWindow.value !== 'character' ? null : {tab: 'quests', questId}
}

const openBestiary = (monsterIcon: string) => {
    if (!isDead.value) characterWindow.value = {tab: 'bestiary', monsterIcon}
}

const onOpenCharacterHotkey = (event: Event) => {
    if (!gameHudActive.value || isDead.value) return
    AudioManager.playGuiButtonClick()
    if (event instanceof CustomEvent && event.detail?.journal) toggleJournal()
    else toggleCharacter()
}

const onOpenInventoryHotkey = () => {
    if (!gameHudActive.value || isDead.value) {
        return
    }

    AudioManager.playGuiButtonClick()
    if (displayInventoryDialog.value) {
        displayInventoryDialog.value = false
        return
    }
    showInventoryDialog()
}

const onInventoryUpdated = (event: Event) => {
    if (!displayInventoryDialog.value) {
        return
    }

    const detail = (event as CustomEvent<{ reason?: string, changedItemIds?: number[] }>).detail
    inventoryDialog.value?.refreshDialogFromInventoryUpdate?.(detail)
}

const onOpenCraftingMenu = (event: Event) => {
    if (!gameHudActive.value || isDead.value) {
        return
    }

    const detail = (event as CustomEvent).detail
    if (!detail) {
        return
    }

    displayCraftingDialog.value = true
    nextTick(() => {
        craftingDialog.value?.openDialog?.(detail)
    })
}

const onCloseCraftingMenu = (npcId?: number) => {
    if (!displayCraftingDialog.value) return
    displayCraftingDialog.value = false
    if (npcId != null && !isDead.value && loginRequestSentFlag.value) {
        NpcInteractionManager.useNpc(npcId, 'crafting')
    }
}

const onOpenNpcUseMenu = (event: Event) => {
    if (!gameHudActive.value || isDead.value) {
        return
    }
    const detail = (event as CustomEvent).detail
    if (!detail) {
        return
    }
    displayNpcUseDialog.value = true
    nextTick(() => {
        npcUseDialog.value?.openDialog?.(detail)
    })
}

const onOpenContainer = () => {
    if (gameHudActive.value && !isDead.value) {
        displayContainerDialog.value = true
    }
}

const closeSettingsWithRestartPrompt = () => {
    displaySettingsDialog.value = false
    displayRestartPrompt.value = true
}

const touchControlsChanged = () => {
    touchControls.value.updateFromSettings()
}

const deviceTypeChanged = () => {
    syncAppViewportSize()
    GameManager.applyHudProfile()
    if (Settings.isPhoneOrTablet()) {
        // The previous profile's minimap had a different size and position.
        const phone = Settings.deviceType === 'PHONE'
        const position = Settings.getDefaultTargetLockPosition(phone ? 30 : 120, phone ? 64 : 250)
        Settings.targetLockBottom = position.bottom
        Settings.targetLockLeft = position.left
    }
    touchControls.value?.updateFromSettings()
}

const toggleGmPanel = () => {
    GMManager.toggleGmPanel()
}

const showDebug = () => {
    Renderer.toggleDebug()
}

const toggleFullscreen = () => {
    void Renderer.toggleFullscreen().catch((error) => console.error('Cannot toggle fullscreen:', error))
}

const reloadPage = async () => {
    await Connector.closeConnection()
    window.location.reload()
}

const restartStarterMine = () => {
    if (localCharacterProfile && restartStarterMineOnDeath.value) void logout(localCharacterProfile)
}

const logout = async (restartProfile?: CharacterProfile) => {
    if (endingSession) return
    endingSession = true
    closeGameplayDialogs()
    gameSessionActive.value = false
    loginRequestSentFlag.value = false
    displayLoginDialog.value = false
    displayGuestCharacterCreationDialog.value = false
    displayAccountCharacterNameDialog.value = false
    accountCharacterNameClaimClass.value = null
    creatingAccountCharacter.value = false
    await new Promise<void>((resolve) => window.setTimeout(resolve, 300))
    loadingPhaseKey.value = 'app.loadingDisconnecting'
    loadingProgress.value = 15
    gameLoading.value = true
    try {
        await GameManager.stopGame(false)
        localCharacterProfile = undefined
    } catch (error) {
        gameSessionActive.value = GameManager.started
        gameLoading.value = false
        showErrorDialog(String(error), true)
        return
    } finally {
        endingSession = false
    }
    if (restartProfile) await startLocalCharacter(restartProfile)
    else {
        gameLoading.value = false
        displayLoginDialog.value = true
    }
}

const requestFullscreen = () => {
    void Renderer.requestFullscreen()
        .then(scheduleTouchControlsLayout)
        .catch((error) => console.error('Cannot enter fullscreen:', error))
}

function resizeEventHandler() {
    syncAppViewportSize()
    if (Renderer.engine && GameManager.started) {
        if (GameManager.onResize()) WorldRenderer.lastPos = null
    }
    scheduleTouchControlsLayout()
}
</script>

<style scoped>
.picture-mode #renderCanvas {
    cursor: none;
}

.picture-mode #miniMapCanvas,
.picture-mode #overlayCanvas {
    visibility: hidden;
    transition: none;
}

.death-dialog-message {
    text-align: center;
}

.minimap-details {
    position: absolute;
    top: calc(var(--hud-minimap-size, 100px) + 8px);
    right: env(safe-area-inset-right, 0px);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-xs);
    pointer-events: none;
}

.quest-tracker-heading {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.quest-tracker-toggle {
    align-self: stretch;
    padding-inline: var(--space-sm);
    background: none;
    border: 0;
    color: var(--hud-light);
    cursor: var(--ui-cursor-pointer);
    pointer-events: auto;
}

.quest-tracker-toggle:hover { color: var(--gold-bright); }
.quest-tracker-toggle i { font-size: .75rem; }
.quest-tracker {
    display: flex;
    align-items: flex-start;
    gap: var(--space-compact);
    padding: var(--space-xs);
    border: 0;
    background: none;
    cursor: var(--ui-cursor-pointer);
    pointer-events: auto;
    white-space: nowrap;
    color: var(--paper);
    text-shadow: 0 1px 3px var(--black), 0 0 4px var(--black);
    font-family: inherit;
    font-size: 0.875rem;
    letter-spacing: inherit;
    line-height: 1.25;
}

.quest-tracker--objectives-unread .quest-tracker-title {
    color: var(--gold);
    animation: quest-title-pulse 1.05s ease-in-out infinite alternate;
}

@keyframes quest-title-pulse {
    from { color: var(--paper); }
    to { text-shadow: 0 1px 3px var(--black), 0 0 7px rgba(var(--gui-gold), .8); }
}

@media (prefers-reduced-motion: reduce) {
    .quest-tracker--objectives-unread .quest-tracker-title { animation: none; }
}

.awakening-prompt {
    position: fixed;
    z-index: 4;
    transform: translate(-50%, 1.65rem);
    text-align: center;
}

.awakening-prompt .dialog-button {
    min-width: 7rem;
    min-height: 44px;
}

.awakening-prompt p {
    color: var(--paper);
    text-shadow: 0 1px 5px rgb(var(--ui-darkest));
}
</style>
