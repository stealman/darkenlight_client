import { Settings } from '@/settings/settings'
import { SuppressionBar } from './suppressionBar'
import { AudioManager } from '@/babylon/audio/audioManager'
import { TargetingManager } from '@/gui/targettingManager'
import { OnScreenMessageManager, OnScreenMessageSeverities } from '@/gui/onScreenMessageManager'
import { MyPlayer } from '@/data/myPlayer'
import { GoldManager } from '@/gui/goldManager'
import { InventoryManager } from '@/data/inventoryManager'
import { ConsumableHelper } from '@/data/items/consumableHelper'
import { CharacterAction, CharacterActions } from '@/data/actions/characterActions'
import { t } from '@/i18n'
import { Connector } from '@/network/connector'
import type { SkillSetTO } from '@/network/messageIfs'
import { GameClasses } from '@/data/gameClass'
import { type Item, WeaponCategories } from '@/data/items/item'
import { getBandageRules, PowerStrikeDamageBonusPercentPerRank, PreciseShotDamageBonusPercentPerRank } from '@game/character/skills/skillSet'
import type { Attackable } from '@/GameManager'

const powerStrikeIconSuffixByWeaponCategory: Partial<Record<string, string>> = {
    [WeaponCategories.SWORD]: 'sword',
    [WeaponCategories.AXE]: 'axe',
    [WeaponCategories.POLEARM]: 'spear',
    [WeaponCategories.MACE]: 'mace',
    [WeaponCategories.WAND]: 'wand',
    [WeaponCategories.STAFF]: 'wand',
}

const autoAttackIconByWeaponCategory: Partial<Record<string, string>> = {
    [WeaponCategories.AXE]: 'btn_attack_axe',
    [WeaponCategories.POLEARM]: 'btn_attack_spear',
    [WeaponCategories.MACE]: 'btn_attack_mace',
    [WeaponCategories.WAND]: 'btn_attack_wand',
    [WeaponCategories.STAFF]: 'btn_attack_staff',
    [WeaponCategories.BOW]: 'btn_attack_ranged',
}

class ActionButtonActionBinding {
    name: string
    toggled: boolean = false
    data: object

    constructor(name: string, data: object) {
        this.name = name
        this.data = data
    }
}

const maxActionButtons = 10

export function actionButtonIndexForKey(key: string) {
    const match = /^F(10|[1-9])$/.exec(key)
    return match ? Number(match[1]) : null
}

const previousMysticActions = ['MAGIC_ARROW', 'AUTO_ATTACK', 'HEALING_SPELL', 'HEAL', 'HEALING_POTION', 'MANA_POTION', 'CAMPING']
const previousStarterBars = [
    ['AUTO_ATTACK', 'HEAL', 'HEALING_POTION', 'EQUIP_STORED_WEAPONS', 'STAMINA_POTION', 'CONSUMABLE_ITEM', 'CAMPING'],
    [...previousMysticActions, 'CONSUMABLE_ITEM'],
    [...previousMysticActions, 'EQUIP_STORED_WEAPONS', 'CONSUMABLE_ITEM'],
    [...previousMysticActions, null, 'CONSUMABLE_ITEM'],
]

function matchesActionBar(bindings: Map<number, ActionButtonActionBinding>, actions: (string | null)[]) {
    return bindings.size === actions.filter(Boolean).length && actions.every((name, index) => {
        const binding = bindings.get(index + 1)
        if (name === null) return !binding
        if (binding?.name !== name || binding.toggled) return false
        const data = binding.data as {cbId?: number} | undefined
        return name === 'CONSUMABLE_ITEM'
            ? data?.cbId === 351 && Object.keys(data).length === 1
            : Object.keys(data ?? {}).length === 0
    })
}

type StoredBindings = {bindings: [number, ActionButtonActionBinding][], introCompleted: boolean}

function defaultBindings() {
    const actions = ['AUTO_ATTACK', 'HEAL']
    if (MyPlayer.myChar?.gameClass === GameClasses.MYSTIC) {
        const skills = MyPlayer.myChar.skillSet
        if (skills.magicArrow?.rank) actions.unshift('MAGIC_ARROW')
        if (skills.burningFlames?.rank) actions.unshift('BURNING_FLAMES')
        if (knowsHealingSpell()) actions.push('HEALING_SPELL')
    }
    return new Map(actions.map((name, index) => [index + 1, new ActionButtonActionBinding(name, {})]))
}

function knowsHealingSpell() {
    return (MyPlayer.myChar?.skillSet?.healingSpell?.rank ?? 0) > 0
}

function countPotions(ids: number[]) {
    return ids.reduce((total, id) => total + InventoryManager.getTotalResourceItemCountByType(id), 0)
}

const BANDAGE_ID = 1

function countBandages() {
    return InventoryManager.getTotalResourceItemCountByType(BANDAGE_ID)
}

type ActionBindingOption = {
    name: string,
    actions: CharacterAction[],
}

class ActionButton {
    index: string
    htmlEl: HTMLElement | null = null
    actionBinding: ActionButtonActionBinding | null = null
    active: boolean = false
    cooldownOverlayEl: HTMLDivElement | null = null
    itemCountEl = document.createElement('span')

    pointerDownTime: number = 0

    constructor(index: string) {
        this.index = index
        this.htmlEl = document.createElement('div')
        this.htmlEl.id = 'act-btn-' + index
        this.htmlEl.className = 'action-button'
        this.cooldownOverlayEl = document.createElement('div')
        this.cooldownOverlayEl.className = 'action-button-cooldown-overlay'
        this.itemCountEl.className = 'stack-count-label'
        const key = document.createElement('kbd')
        key.textContent = 'F' + index
        this.htmlEl.append(this.cooldownOverlayEl, key)

        this.htmlEl.onpointerdown = (e) => { e.preventDefault(); this.pointerDown() }
        this.htmlEl.onpointerup = (e) => { e.preventDefault(); this.pointerUp() }
    }

    onFrame(time: number) {
        if (this.actionBinding && CharacterActions.getActionByName(this.actionBinding.name).toggleable && this.pointerDownTime > 0 && (time - this.pointerDownTime) > 750) {
            this.pointerDownTime = 0
            this.onToggle()
        }

        // Keyboard holds must still toggle actions with the bar hidden.
        if (Settings.hud.actions) this.updateCooldownState(time)
    }

    pointerDown() {
        if (MyPlayer.isDead.value) {
            return
        }
        this.pointerDownTime = Date.now()
        if (ActionButtonsManager.captureActionButton(parseInt(this.index))) {
            AudioManager.playGuiButtonClick()
            this.pointerDownTime = 0
            return
        }
        ActionButtonsManager.onclickActionButton(parseInt(this.index))
    }

    pointerUp() {
        this.pointerDownTime = 0
    }

    onToggle() {
        this.actionBinding!.toggled = !this.actionBinding!.toggled
        if (this.actionBinding?.toggled) {
            this.htmlEl!.classList.add('toggled')
        } else {
            this.htmlEl!.classList.remove('toggled')
        }
        ActionButtonsManager.toggleStateChange(this.actionBinding!.name, this.actionBinding!.toggled)
        AudioManager.playGuiButtonToggle(this.actionBinding!.toggled)
    }

    setBinding(binding: ActionButtonActionBinding) {
        this.clearItemState()
        this.actionBinding = binding
        const action = ActionButtonsManager.getActionForBinding(binding)
        if (!action) {
            this.clearBinding()
            return
        }
        const consumableCbId = ActionButtonsManager.getBoundConsumableCbId(binding)
        this.setImage(consumableCbId === null ? action.image : ActionButtonsManager.getConsumableItemImage(consumableCbId), consumableCbId !== null)
        this.setItemsAvailabilityState()

        if (action.toggleable && binding.toggled) {
            this.htmlEl!.classList.add('toggled')
        } else {
            this.htmlEl!.classList.remove('toggled')
        }
    }

    clearBinding() {
        this.actionBinding = null
        this.clearItemState()
        this.htmlEl!.querySelector('img')?.remove()
        this.htmlEl!.classList.remove('toggled')
        this.htmlEl!.classList.remove('action-button--item')
        this.setCooldownPercent(100)
    }

    setImage(imageSrc: string, directPath: boolean = false) {
        let img = this.htmlEl!.querySelector('img') as HTMLImageElement
        if (!img) {
            img = document.createElement('img')
            img.className = 'action-icon'
            img.draggable = false
            this.htmlEl!.appendChild(img)
        }
        const iconUrl = directPath ? imageSrc : this.resolveImagePath(imageSrc)
        this.htmlEl!.classList.toggle('action-button--item', directPath)
        img.src = iconUrl
    }

    clearItemState() {
        this.itemCountEl.remove()
        this.htmlEl!.classList.remove('low-bandages', 'unavailable')
    }

    setItemCount(count: number) {
        const label = this.itemCountEl
        label.textContent = String(count)
        label.style.setProperty('--digits', String(label.textContent.length))
        if (!label.parentElement) this.htmlEl!.appendChild(label)
        this.htmlEl!.classList.toggle('unavailable', count === 0)
    }

    setItemsAvailabilityState() {
        if (!this.actionBinding) {
            this.htmlEl!.classList.remove('unavailable')
            return
        }

        switch (this.actionBinding.name) {
            case CharacterActions.HEAL.name: {
                const count = countBandages()
                if (count >= 100) return this.clearItemState()
                this.setItemCount(count)
                this.htmlEl!.classList.toggle('low-bandages', count < 50)
                return
            }
            case CharacterActions.HEALING_POTION.name:
                this.setItemCount(countPotions(ConsumableHelper.getHealingPotionIds()))
                return
            case CharacterActions.MANA_POTION.name:
                this.setItemCount(countPotions(ConsumableHelper.getManaPotionIds()))
                return
            case CharacterActions.STAMINA_POTION.name:
                this.setItemCount(countPotions(ConsumableHelper.getStaminaPotionIds()))
                return
            case CharacterActions.CAMPING.name:
                this.htmlEl!.classList.toggle('unavailable', !ActionButtonsManager.hasCampWoodAvailable())
                return
            case CharacterActions.POWER_STRIKE.name:
                this.htmlEl!.classList.toggle('unavailable', !MyPlayer.myChar?.getWeapon() || MyPlayer.myChar.isWeaponRanged())
                return
            case CharacterActions.PRECISE_SHOT.name:
                this.htmlEl!.classList.toggle('unavailable', !MyPlayer.myChar?.isWeaponRanged())
                return
            case CharacterActions.WEAPON_SPECIAL_ATTACK.name:
                this.htmlEl!.classList.toggle('unavailable', !MyPlayer.myChar?.getWeapon())
                return
            default:
                const consumableCbId = ActionButtonsManager.getBoundConsumableCbId(this.actionBinding)
                if (consumableCbId === null) {
                    this.htmlEl!.classList.remove('unavailable')
                    return
                }
                const count = InventoryManager.getTotalResourceItemCountByType(consumableCbId)
                if (ConsumableHelper.isItemPotion(consumableCbId)) {
                    this.setItemCount(count)
                } else {
                    this.htmlEl!.classList.toggle('unavailable', count <= 0)
                }
        }
    }

    refreshConsumableImage() {
        const consumableCbId = ActionButtonsManager.getBoundConsumableCbId(this.actionBinding)
        if (consumableCbId !== null) {
            this.setImage(ActionButtonsManager.getConsumableItemImage(consumableCbId), true)
        }
    }

    updateCooldownState(actualTime: number) {
        if (!this.actionBinding) {
            this.setCooldownPercent(100)
            return
        }

        const action = ActionButtonsManager.getActionForBinding(this.actionBinding)
        if (!action) {
            this.setCooldownPercent(100)
            return
        }

        const consumableCbId = ActionButtonsManager.getBoundConsumableCbId(this.actionBinding)
        if (consumableCbId !== null && ConsumableHelper.isItemPotion(consumableCbId)) {
            this.setCooldownPercent(MyPlayer.getCooldownPercent(actualTime, MyPlayer.lastPotionUseTime, MyPlayer.nextPotionUseTime))
            return
        }

        this.setCooldownPercent(MyPlayer.getActionCooldownPercent(action, actualTime))
    }

    setCooldownPercent(percent: number) {
        const safePercent = Math.max(0, Math.min(100, percent))
        // Ready buttons are polled every other frame, often for the entire session.
        if (safePercent === 100 && this.cooldownOverlayEl!.style.display === 'none') return
        this.cooldownOverlayEl!.style.setProperty('--cooldown-progress', safePercent.toString())

        if (safePercent >= 100) {
            this.cooldownOverlayEl!.style.display = 'none'
            this.htmlEl!.classList.remove('cooldown-active')
            return
        }

        this.cooldownOverlayEl!.style.display = 'block'
        if (!this.active) {
            this.htmlEl!.classList.toggle('cooldown-active', true)
        }
    }

    resolveImagePath(imageSrc: string) {
        if (imageSrc == CharacterActions.AUTO_ATTACK.image) {
            const categoryIcon = autoAttackIconByWeaponCategory[MyPlayer.myChar?.getWeapon()?.weaponCategory ?? '']
            if (categoryIcon) {
                imageSrc = categoryIcon
            } else if (MyPlayer.myChar?.isWeaponAxe()) {
                imageSrc = 'btn_attack_axe'
            }
        }
        if (imageSrc == CharacterActions.POWER_STRIKE.image) {
            const suffix = powerStrikeIconSuffixByWeaponCategory[MyPlayer.myChar?.getWeapon()?.weaponCategory ?? '']
            imageSrc = `btn_power_strike_${suffix ?? 'sword'}`
        }

        return `/images/icons/buttons/${imageSrc}.png`
    }

    activated() {
        this.active = true
        this.htmlEl!.classList.add('active')
    }

    deactivated() {
        this.active = false
        this.htmlEl!.classList.remove('active')
        if (this.cooldownOverlayEl?.style.display === 'block') {
            this.htmlEl!.classList.add('cooldown-active')
        }
    }
}

export const ActionButtonsManager = {
    actionBindingKey: null as string | null,
    introCompleted: false,

    buttonsPanel1: null as HTMLElement,
    buttonsPanel2: null as HTMLElement,
    suppressionBar: null as SuppressionBar | null,
    bindings: new Map<number, ActionButtonActionBinding>(),
    actionButtons: new Map<number, ActionButton>(),

    stopButton: null as HTMLElement,
    actionButtonCaptureHandler: null as ((index: number) => void) | null,

    initialize() {
        this.buttonsPanel1 = document.getElementById('action-buttons-1') as HTMLElement
        this.buttonsPanel2 = document.getElementById('action-buttons-2') as HTMLElement
        this.stopButton = document.getElementById('btn-action-stop') as HTMLElement

        for (let i = 1; i <= maxActionButtons; i++) {
            this.actionButtons.set(i, new ActionButton(i.toString()))
        }

        this.renderActionButtons()
    },

    loadBindingsForCharacter(characterId: number, characterName: string, startFresh = false, escapeCompleted = false) {
        const saveSlot = Connector.localSaveSlot
        this.actionBindingKey = saveSlot === undefined
            ? `DARKENLIGHT_CHARACTER_${characterId}_ACTION_BUTTONS_BINDINGS`
            : `DARKENLIGHT_LOCAL_CHARACTER:${saveSlot}:${encodeURIComponent(characterName)}:ACTION_BUTTONS_BINDINGS`
        const stored = startFresh ? null : localStorage.getItem(this.actionBindingKey)
        const saved = stored ? JSON.parse(stored) as StoredBindings | StoredBindings['bindings'] : null
        const record = Array.isArray(saved) ? {bindings: saved, introCompleted: false} : saved
        this.introCompleted = record?.introCompleted ?? false
        this.bindings = new Map(record?.bindings)
        if (!record || (!this.introCompleted && previousStarterBars.some(actions => matchesActionBar(this.bindings, actions)))) {
            this.bindings = defaultBindings()
        }
        if (escapeCompleted) this.applyIntroCompletion()
        if (!knowsHealingSpell()) {
            for (const [index, binding] of this.bindings) {
                if (binding.name === CharacterActions.HEALING_SPELL.name) this.bindings.delete(index)
            }
        }
        this.storeBindings()
        this.renderActionButtons()
        this.notifyBindingsChanged()
    },

    applyIntroCompletion() {
        if (this.introCompleted) return false
        this.introCompleted = true
        if (MyPlayer.myChar?.gameClass === GameClasses.FIGHTER && InventoryManager.initializeFighterMineExitWeapons()) {
            this.bindings.set(4, new ActionButtonActionBinding(CharacterActions.EQUIP_STORED_WEAPONS.name, {}))
        }
        return true
    },

    insertBinding(index: number, action: CharacterAction) {
        let free = index
        while (free <= maxActionButtons && this.bindings.has(free)) free++
        if (free > maxActionButtons) return false
        for (let i = free; i > index; i--) this.bindings.set(i, this.bindings.get(i - 1)!)
        this.bindings.set(index, new ActionButtonActionBinding(action.name, {}))
        return true
    },

    bindLearnedWeaponAttack(skills: SkillSetTO) {
        const {AUTO_ATTACK, POWER_STRIKE, PRECISE_SHOT, WEAPON_SPECIAL_ATTACK} = CharacterActions
        const action = skills.powerStrike?.rank && skills.preciseShot?.rank
            ? WEAPON_SPECIAL_ATTACK
            : skills.powerStrike?.rank ? POWER_STRIKE : PRECISE_SHOT
        let autoAttackSlot = 0
        let firstFree = 0
        for (let i = 1; i <= maxActionButtons; i++) {
            const name = this.bindings.get(i)?.name
            if (!name && !firstFree) firstFree = i
            if (name === AUTO_ATTACK.name && !autoAttackSlot) autoAttackSlot = i
            if (name === action.name || name === WEAPON_SPECIAL_ATTACK.name) return false
            if (name === POWER_STRIKE.name || name === PRECISE_SHOT.name) {
                this.bindings.set(i, new ActionButtonActionBinding(action.name, {}))
                return true
            }
        }
        if (autoAttackSlot && this.insertBinding(autoAttackSlot + 1, action)) return true
        return firstFree > 0 && this.insertBinding(firstFree, action)
    },

    onSkillsChanged(previous: SkillSetTO, skills: SkillSetTO) {
        let changed = false
        if ((skills.powerStrike?.rank && !previous.powerStrike?.rank) ||
            (skills.preciseShot?.rank && !previous.preciseShot?.rank)) {
            changed = this.bindLearnedWeaponAttack(skills)
        }
        if (MyPlayer.myChar?.gameClass === GameClasses.MYSTIC) {
            const bound = (name: string) => [...this.bindings.values()].some(binding => binding.name === name)
            if (skills.magicArrow?.rank && !previous.magicArrow?.rank && !bound('MAGIC_ARROW')) {
                if (this.insertBinding(2, CharacterActions.MAGIC_ARROW)) changed = true
            }
            if (skills.healingSpell?.rank && !previous.healingSpell?.rank && !bound('HEALING_SPELL')) {
                let free = Math.max(0, ...this.bindings.keys()) + 1
                if (free > maxActionButtons) {
                    free = maxActionButtons
                    while (this.bindings.has(free)) free--
                }
                if (free > 0) {
                    this.bindings.set(free, new ActionButtonActionBinding('HEALING_SPELL', {}))
                    changed = true
                }
            }
        }
        if (changed) {
            this.storeBindings()
            this.renderActionButtons()
            this.setActiveAction(MyPlayer.activeAction)
        }
        this.notifyBindingsChanged()
    },

    finishIntro() {
        if (!this.applyIntroCompletion()) return
        this.storeBindings()
        this.renderActionButtons()
        this.setActiveAction(MyPlayer.activeAction)
        this.notifyBindingsChanged()
    },

    onFrame(time: number) {
        this.actionButtons.forEach((btn) => {
            btn.onFrame(time)
        })
    },

    externalPressActionButton(index: number) {
        const actionButton = this.actionButtons.get(index)
        if (actionButton) {
            actionButton.pointerDown()
        }
    },

    externalReleaseActionButton(index: number) {
        const actionButton = this.actionButtons.get(index)
        if (actionButton) {
            actionButton.pointerUp()
        }
    },

    getSlotCount() {
        return maxActionButtons
    },

    renderActionButtons() {
        this.suppressionBar?.dispose()
        this.suppressionBar = null
        this.buttonsPanel1.innerHTML = ''
        this.buttonsPanel2.innerHTML = ''

        const layout = Settings.actionButtonsLayout
        const touch = Settings.isPhoneOrTablet()
        const count = this.getSlotCount()
        this.buttonsPanel2.style.flexDirection = layout === '2COLUMN' ? 'column' : 'row'

        this.actionButtons.forEach((btn, index) => {
            const binding = this.bindings.get(index)
            if (binding) {
                btn.setBinding(binding)
            } else {
                btn.clearBinding()
            }
            const secondPanel = touch && layout !== '1COLUMN' && index > count / 2
            const actualPanel = secondPanel ? this.buttonsPanel2 : this.buttonsPanel1
            actualPanel.appendChild(btn.htmlEl!)
        })

        if (!touch) {
            this.suppressionBar = new SuppressionBar(this.buttonsPanel1)
        }
        this.buttonsPanel1.style.display = this.buttonsPanel1.childElementCount ? 'flex' : 'none'
        this.buttonsPanel2.style.display = this.buttonsPanel2.childElementCount ? 'flex' : 'none'
        this.updateLayout(Settings.actionButtonSize)
        this.refreshItemsAvailability()
    },

    onclickActionButton(index: number) {
        if (MyPlayer.isDead.value) {
            return
        }
        const actionButton = this.actionButtons.get(index)
        if (actionButton && actionButton.actionBinding) {
            AudioManager.playGuiButtonClick()

            switch (actionButton.actionBinding.name) {
                case CharacterActions.AUTO_ATTACK.name:
                    this.clickOnAutoAttackButton()
                    break
                case CharacterActions.POWER_STRIKE.name:
                    this.clickOnPowerStrikeButton()
                    break
                case CharacterActions.MAGIC_ARROW.name: {
                    if ((MyPlayer.myChar?.skillSet?.magicArrow?.rank ?? 0) < 1) break
                    MyPlayer.castOffensiveSpell('magicArrow')
                    break
                }
                case CharacterActions.BURNING_FLAMES.name:
                    if ((MyPlayer.myChar?.skillSet?.burningFlames?.rank ?? 0) > 0) MyPlayer.castOffensiveSpell('burningFlames')
                    break
                case CharacterActions.HEALING_SPELL.name: {
                    if (!knowsHealingSpell()) break
                    MyPlayer.castHealingSpell()
                    break
                }
                case CharacterActions.PRECISE_SHOT.name:
                    this.clickOnPreciseShotButton()
                    break
                case CharacterActions.WEAPON_SPECIAL_ATTACK.name:
                    this.clickOnWeaponSpecialAttackButton()
                    break
                case CharacterActions.HEAL.name:
                    this.clickOnHealingButton()
                    break
                case CharacterActions.HEALING_POTION.name:
                    this.clickOnHealingPotionButton()
                    break
                case CharacterActions.MANA_POTION.name:
                    this.clickOnManaPotionButton()
                    break
                case CharacterActions.STAMINA_POTION.name:
                    this.clickOnStaminaPotionButton()
                    break
                case CharacterActions.CONSUMABLE_ITEM.name:
                    this.clickOnConsumableItemButton(this.getBoundConsumableCbId(actionButton.actionBinding))
                    break
                case CharacterActions.EQUIP_STORED_WEAPONS.name:
                    this.clickOnEquipStoredWeaponsButton()
                    break
                case CharacterActions.CAMPING.name:
                    this.clickOnCampingButton()
                    break
            }
        }
    },

    setActiveAction(action: CharacterAction | null) {
        this.actionButtons.forEach((btn) => {
            if (btn.actionBinding && (btn.actionBinding.name === action?.name ||
                (action?.name === CharacterActions.AUTO_ATTACK.name && MyPlayer.powerStrikeQueued && btn.actionBinding.name === CharacterActions.POWER_STRIKE.name) ||
                (action?.name === CharacterActions.AUTO_ATTACK.name && MyPlayer.preciseShotQueued && btn.actionBinding.name === CharacterActions.PRECISE_SHOT.name) ||
                (action?.name === CharacterActions.AUTO_ATTACK.name && (MyPlayer.powerStrikeQueued || MyPlayer.preciseShotQueued) &&
                    btn.actionBinding.name === CharacterActions.WEAPON_SPECIAL_ATTACK.name))) {
                btn.activated()
            } else {
                btn.deactivated()
            }
        })
    },

    clickOnAutoAttackButton() {
        if (!TargetingManager.selectedTarget) {
            TargetingManager.cycleThroughClosestTargets()
            return
        }
        if (MyPlayer.activeAction &&
            MyPlayer.activeAction.name === CharacterActions.AUTO_ATTACK.name &&
            MyPlayer.myChar.autoAttackTarget && MyPlayer.myChar.autoAttackTarget === TargetingManager.selectedTarget) {
            MyPlayer.stopActions()
            return
        }

        /**
        if (!InventoryManager.hasStoredWeaponSetupEquipped()) {
            InventoryManager.equipStoredWeaponSetup('primary')
        }*/

        TargetingManager.checkAutoAttackOnSelectedTarget(true)
    },

    clickOnPowerStrikeButton() {
        if (!TargetingManager.selectedTarget) {
            TargetingManager.cycleThroughClosestTargets()
            return
        }
        if (!MyPlayer.myChar.getWeapon() || MyPlayer.myChar.isWeaponRanged()) {
            OnScreenMessageManager.addMessage(t('messages.powerStrikeRequiresMeleeWeapon'), OnScreenMessageSeverities.ERROR)
            return
        }
        if (MyPlayer.powerStrikeCooldownEnd > Date.now()) {
            const remainingSeconds = Math.ceil((MyPlayer.powerStrikeCooldownEnd - Date.now()) / 1000)
            OnScreenMessageManager.addMessage(t('messages.powerStrikeOnCooldown', { seconds: remainingSeconds }), OnScreenMessageSeverities.ERROR)
            return
        }
        const target = TargetingManager.selectedTarget
        if (!target || !TargetingManager.isAttackableTarget(target)) {
            OnScreenMessageManager.addMessage(t('messages.powerStrikeRequiresTarget'), OnScreenMessageSeverities.ERROR)
            return
        }

        MyPlayer.queueWeaponAttack('powerStrike', target as Attackable)
    },

    clickOnPreciseShotButton() {
        if (!TargetingManager.selectedTarget) {
            TargetingManager.cycleThroughClosestTargets()
            return
        }
        if (!MyPlayer.myChar.getWeapon() || !MyPlayer.myChar.isWeaponRanged()) {
            OnScreenMessageManager.addMessage(t('messages.preciseShotRequiresBow'), OnScreenMessageSeverities.ERROR)
            return
        }
        if (MyPlayer.preciseShotCooldownEnd > Date.now()) {
            const remainingSeconds = Math.ceil((MyPlayer.preciseShotCooldownEnd - Date.now()) / 1000)
            OnScreenMessageManager.addMessage(t('messages.preciseShotOnCooldown', { seconds: remainingSeconds }), OnScreenMessageSeverities.ERROR)
            return
        }
        const target = TargetingManager.selectedTarget
        if (!target || !TargetingManager.isAttackableTarget(target)) {
            OnScreenMessageManager.addMessage(t('messages.preciseShotRequiresTarget'), OnScreenMessageSeverities.ERROR)
            return
        }

        MyPlayer.queueWeaponAttack('preciseShot', target as Attackable)
    },

    clickOnWeaponSpecialAttackButton() {
        if (MyPlayer.myChar.isWeaponRanged()) {
            this.clickOnPreciseShotButton()
            return
        }
        this.clickOnPowerStrikeButton()
    },

    clickOnHealingButton() {
        if (countBandages() <= 0) { OnScreenMessageManager.addMessage(t('messages.noBandages'), OnScreenMessageSeverities.ERROR); return }
        if (MyPlayer.activeAction && MyPlayer.activeAction.name === CharacterActions.HEAL.name) {
            MyPlayer.stopActions()
            return
        }
        MyPlayer.startHealingAction()
    },

    clickOnHealingPotionButton() {
        if (!ActionButtonsManager.hasHealingPotionAvailable()) { OnScreenMessageManager.addMessage(t('messages.noHealthPotions'), OnScreenMessageSeverities.ERROR); return }
        ConsumableHelper.clickOnConsumeHealingPotion()
    },

    clickOnManaPotionButton() {
        if (!ActionButtonsManager.hasManaPotionAvailable()) { OnScreenMessageManager.addMessage(t('messages.noManaPotions'), OnScreenMessageSeverities.ERROR); return }
        ConsumableHelper.clickOnConsumeManaPotion()
    },

    clickOnStaminaPotionButton() {
        if (!ActionButtonsManager.hasStaminaPotionAvailable()) { OnScreenMessageManager.addMessage(t('messages.noStaminaPotions'), OnScreenMessageSeverities.ERROR); return }
        ConsumableHelper.clickOnConsumeStaminaPotion()
    },

    clickOnConsumableItemButton(cbId: number | null) {
        if (cbId === null || InventoryManager.getTotalResourceItemCountByType(cbId) <= 0) {
            return
        }
        ConsumableHelper.clickOnConsumeItem(cbId)
    },

    clickOnEquipStoredWeaponsButton() {
        InventoryManager.clickOnEquipStoredWeaponsButton()
    },

    clickOnCampingButton() {
        if (MyPlayer.activeAction && MyPlayer.activeAction.name === CharacterActions.CAMPING.name) {
            MyPlayer.myChar.clearTimedAction()
            MyPlayer.stopActions()
            return
        }

        const campWoodId = [...ConsumableHelper.getCampWoodIds()]
            .sort((a, b) => a - b)
            .find(cbId => InventoryManager.getTotalResourceItemCountByType(cbId) > 0)

        if (!campWoodId) {
            OnScreenMessageManager.addMessage(t('messages.noCampWood'), OnScreenMessageSeverities.ERROR)
            return
        }

        ConsumableHelper.clickOnCreateCamp(campWoodId)
    },

    toggleStateChange(actionName: string, toggled: boolean) {
        this.storeBindings()
        switch (actionName) {
            case CharacterActions.AUTO_ATTACK.name:
                OnScreenMessageManager.addMessage(t('messages.autoAttack', {
                    state: toggled ? t('messages.enabled') : t('messages.disabled')
                }))
                break
        }
    },

    isButtonToggled(action: CharacterAction): boolean {
        for (const btn of this.actionButtons.values()) {
            if (btn.actionBinding && btn.actionBinding.name === action.name) {
                return btn.actionBinding.toggled
            }
        }
        return false
    },

    getEquippedWeaponSpecialAction(): CharacterAction {
        return MyPlayer.myChar?.isWeaponRanged()
            ? CharacterActions.PRECISE_SHOT
            : CharacterActions.POWER_STRIKE
    },

    getActionForBinding(binding: ActionButtonActionBinding): CharacterAction | undefined {
        if (binding.name === CharacterActions.WEAPON_SPECIAL_ATTACK.name) {
            return this.getEquippedWeaponSpecialAction()
        }
        return CharacterActions.getActionByName(binding.name)
    },

    storeBindings() {
        if (!this.actionBindingKey) {
            return
        }
        localStorage.setItem(this.actionBindingKey, JSON.stringify({
            bindings: [...this.bindings], introCompleted: this.introCompleted,
        } satisfies StoredBindings))
    },

    getBindingIconForIndex(index: number): string | null {
        return this.getBindingIconsForIndex(index)[0] ?? null
    },

    getBindingIconsForIndex(index: number): string[] {
        const binding = this.bindings.get(index)
        if (!binding) return []

        const consumableCbId = this.getBoundConsumableCbId(binding)
        if (consumableCbId !== null) return [this.getConsumableItemImage(consumableCbId)]

        const actionButton = this.actionButtons.get(index)
        if (!actionButton) return []

        if (binding.name === CharacterActions.WEAPON_SPECIAL_ATTACK.name) {
            return [CharacterActions.POWER_STRIKE, CharacterActions.PRECISE_SHOT]
                .map(action => actionButton.resolveImagePath(action.image))
        }

        const imageSrc = CharacterActions.getActionByName(binding.name)?.image
        if (!imageSrc) return []

        return [actionButton.resolveImagePath(imageSrc)]
    },

    getBindingDescriptionsForIndex(index: number): string[] {
        const binding = this.bindings.get(index)
        if (!binding) return []

        if (binding.name === CharacterActions.WEAPON_SPECIAL_ATTACK.name) {
            return [CharacterActions.POWER_STRIKE, CharacterActions.PRECISE_SHOT]
                .map(action => `${action.nameLoc}: ${this.getActionDescription(action.name)}`)
        }

        const consumableCbId = this.getBoundConsumableCbId(binding)
        if (consumableCbId !== null) {
            const itemName = InventoryManager.inventory.find(item => item.cbType === 'R' && item.cbId === consumableCbId)?.name ?? ''
            if (ConsumableHelper.getHealingPotionIds().includes(consumableCbId)) {
                return [`${itemName}: ${CharacterActions.HEALING_POTION.descLoc}`]
            }
            if (ConsumableHelper.getManaPotionIds().includes(consumableCbId)) {
                return [`${itemName}: ${CharacterActions.MANA_POTION.descLoc}`]
            }
            if (ConsumableHelper.getStaminaPotionIds().includes(consumableCbId)) {
                return [`${itemName}: ${CharacterActions.STAMINA_POTION.descLoc}`]
            }
            return itemName ? [itemName] : []
        }

        const action = CharacterActions.getActionByName(binding.name)
        return action ? [`${action.nameLoc}: ${this.getActionDescription(action.name)}`] : []
    },

    getActionDescription(actionName: string): string {
        const action = CharacterActions.getActionByName(actionName)
        if (!action) return ''
        if (actionName === CharacterActions.HEAL.name) {
            const {safeDistance, strongAttackersOnly} = getBandageRules(MyPlayer.myChar?.skillSet?.healing?.rank ?? 0)
            const rule = safeDistance === 0 ? t('skills.bonuses.unrestrictedBandaging')
                : t(strongAttackersOnly ? 'actions.healMasterDistance' : 'actions.healSafeDistance', {distance: safeDistance})
            return `${action.descLoc} ${rule}`
        }
        if (actionName !== CharacterActions.POWER_STRIKE.name && actionName !== CharacterActions.PRECISE_SHOT.name) return action.descLoc

        const preciseShot = actionName === CharacterActions.PRECISE_SHOT.name
        const progress = preciseShot ? MyPlayer.myChar?.skillSet?.preciseShot : MyPlayer.myChar?.skillSet?.powerStrike
        const bonus = preciseShot
            ? progress?.preciseShotDamageBonusPercent ?? (progress?.rank ?? 0) * (progress?.preciseShotDamageBonusPercentPerRank ?? PreciseShotDamageBonusPercentPerRank)
            : progress?.powerStrikeDamageBonusPercent ?? (progress?.rank ?? 0) * (progress?.powerStrikeDamageBonusPercentPerRank ?? PowerStrikeDamageBonusPercentPerRank)
        return t(action.descKey, {bonus})
    },

    getBindingActionNameForIndex(index: number): string | null {
        return this.bindings.get(index)?.name ?? null
    },

    getAvailableActionsForBindings(): ActionBindingOption[] {
        const actions = [
            CharacterActions.AUTO_ATTACK,
            CharacterActions.HEAL,
            CharacterActions.HEALING_POTION,
            CharacterActions.MANA_POTION,
            CharacterActions.STAMINA_POTION,
            CharacterActions.EQUIP_STORED_WEAPONS,
            CharacterActions.CAMPING,
        ]
        const hasPowerStrike = (MyPlayer.myChar?.skillSet?.powerStrike?.rank ?? 0) > 0
        const hasPreciseShot = (MyPlayer.myChar?.skillSet?.preciseShot?.rank ?? 0) > 0
        if ((MyPlayer.myChar?.skillSet?.magicArrow?.rank ?? 0) > 0) actions.splice(1, 0, CharacterActions.MAGIC_ARROW)
        if ((MyPlayer.myChar?.skillSet?.burningFlames?.rank ?? 0) > 0) actions.splice(1, 0, CharacterActions.BURNING_FLAMES)
        if (knowsHealingSpell()) actions.splice(1, 0, CharacterActions.HEALING_SPELL)
        const options = actions.map(action => ({name: action.name, actions: [action]}))

        if (hasPowerStrike && hasPreciseShot) {
            options.splice(1, 0, {
                name: CharacterActions.WEAPON_SPECIAL_ATTACK.name,
                actions: [CharacterActions.POWER_STRIKE, CharacterActions.PRECISE_SHOT],
            })
        } else if (hasPowerStrike) {
            options.splice(1, 0, {name: CharacterActions.POWER_STRIKE.name, actions: [CharacterActions.POWER_STRIKE]})
        } else if (hasPreciseShot) {
            options.splice(1, 0, {name: CharacterActions.PRECISE_SHOT.name, actions: [CharacterActions.PRECISE_SHOT]})
        }
        return options
    },

    setBindingForIndex(index: number, actionName: string) {
        const action = CharacterActions.getActionByName(actionName)
        if (!action) return

        this.bindings.set(index, new ActionButtonActionBinding(action.name, {}))
        this.storeBindings()
        this.renderActionButtons()
        this.setActiveAction(MyPlayer.activeAction)
        this.notifyBindingsChanged()
    },

    getInventoryAction(item: Item): CharacterAction | null {
        if (item.cbType !== 'R') return null
        if (item.cbId === BANDAGE_ID) return CharacterActions.HEAL
        if (ConsumableHelper.isItemCampWood(item)) return CharacterActions.CAMPING
        return ConsumableHelper.isItemConsumable(item) ? CharacterActions.CONSUMABLE_ITEM : null
    },

    setInventoryBindingForIndex(index: number, item: Item) {
        const action = this.getInventoryAction(item)
        if (!action) return
        if (action === CharacterActions.CONSUMABLE_ITEM) {
            this.setConsumableBindingForIndex(index, item.cbId)
        } else {
            this.setBindingForIndex(index, action.name)
        }
    },

    setConsumableBindingForIndex(index: number, cbId: number) {
        this.bindings.forEach((binding, bindingIndex) => {
            if (bindingIndex !== index && this.getBoundConsumableCbId(binding) === cbId) {
                this.bindings.delete(bindingIndex)
            }
        })
        this.bindings.set(index, new ActionButtonActionBinding(CharacterActions.CONSUMABLE_ITEM.name, {cbId}))
        this.storeBindings()
        this.renderActionButtons()
        this.setActiveAction(MyPlayer.activeAction)
        this.notifyBindingsChanged()
    },

    getBoundConsumableCbId(binding: ActionButtonActionBinding | null): number | null {
        if (binding?.name !== CharacterActions.CONSUMABLE_ITEM.name) return null
        const cbId = Number(((binding.data ?? {}) as {cbId?: number}).cbId)
        return Number.isFinite(cbId) ? cbId : null
    },

    getConsumableItemImage(cbId: number): string {
        const imageUrl = InventoryManager.inventory.find(item => item.cbType === 'R' && item.cbId === cbId)?.imgUrl
        if (!imageUrl) return '/images/icons/buttons/btn_heal_potion.png'
        return imageUrl.startsWith('/') ? imageUrl : `/${imageUrl}`
    },

    startActionButtonCapture(handler: (index: number) => void) {
        this.actionButtonCaptureHandler = handler
    },

    stopActionButtonCapture() {
        this.actionButtonCaptureHandler = null
    },

    captureActionButton(index: number): boolean {
        if (!this.actionButtonCaptureHandler) return false
        this.actionButtonCaptureHandler(index)
        return true
    },

    clearBindingForIndex(index: number) {
        this.bindings.delete(index)
        this.storeBindings()
        this.renderActionButtons()
        this.setActiveAction(MyPlayer.activeAction)
        this.notifyBindingsChanged()
    },

    notifyBindingsChanged() {
        window.dispatchEvent(new Event('ui:action-bindings-updated'))
    },

    updateLayout(newSize: number) {
        GoldManager.setSize(newSize)
        document.documentElement.style.setProperty('--hud-button-size', `${newSize}px`)
        const app = document.getElementById('app')!
        app.dataset.actionLayout = Settings.actionButtonsLayout
        app.style.setProperty('--hud-button-level', String((newSize - 48) / 16))
        app.style.setProperty('--hud-action-offset', Settings.actionButtonsYOffset + 'px')
    },

    refreshItemsAvailability() {
        this.actionButtons.forEach((btn) => {
            btn.refreshConsumableImage()
            btn.setItemsAvailabilityState()
        })
    },

    hasHealingPotionAvailable(): boolean {
        return ConsumableHelper.getHealingPotionIds().some(cbId => InventoryManager.getTotalResourceItemCountByType(cbId) > 0)
    },

    hasManaPotionAvailable(): boolean {
        return ConsumableHelper.getStrongestManaPotionId() !== undefined
    },

    hasStaminaPotionAvailable(): boolean {
        return ConsumableHelper.getStaminaPotionIds().some(cbId => InventoryManager.getTotalResourceItemCountByType(cbId) > 0)
    },

    hasCampWoodAvailable(): boolean {
        return ConsumableHelper.getCampWoodIds().some(cbId => InventoryManager.getTotalResourceItemCountByType(cbId) > 0)
    },

    charEquipChanged() {
        this.actionButtons.forEach((btn) => {
            if (btn.actionBinding?.name === CharacterActions.AUTO_ATTACK.name) {
                btn.setImage(CharacterActions.AUTO_ATTACK.image)
            }
            if (btn.actionBinding?.name === CharacterActions.POWER_STRIKE.name) {
                btn.setImage(CharacterActions.POWER_STRIKE.image)
            }
            if (btn.actionBinding?.name === CharacterActions.PRECISE_SHOT.name) {
                btn.setImage(CharacterActions.PRECISE_SHOT.image)
            }
            if (btn.actionBinding?.name === CharacterActions.WEAPON_SPECIAL_ATTACK.name) {
                btn.setImage(this.getEquippedWeaponSpecialAction().image)
            }
            btn.setItemsAvailabilityState()
        })
        this.notifyBindingsChanged()
    }
}
