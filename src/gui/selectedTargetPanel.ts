import { MyPlayer } from '@/data/myPlayer'
import { Monster } from '@/babylon/monsters/monster'
import { TargetingManager } from '@/gui/targettingManager'
import { TooltipOverlayContent, TooltipOverlayManager } from '@/gui/tooltipOverlayManager'
import { t } from '@/i18n'
import { MonsterCatalog } from '@/data/monsterCatalog'
import type { TooltipOverlayRow } from '@/gui/tooltipOverlayManager'
import { GameClasses } from '@/data/gameClass'
import { classIcon } from './classIcon'
import { getRelationColor } from './combatColors'
import targetVines from './target-vines.svg?raw'

export const SelectedTargetPanel = {
    tooltipOwnerKey: 'selected-target-panel' as string,
    tooltipRefreshIntervalMs: 250 as number,
    panel: null as HTMLDivElement | null,
    guiButtons: null as HTMLElement | null,
    nameEl: null as HTMLSpanElement | null,
    nameTextEl: null as HTMLSpanElement | null,
    skullsEl: null as HTMLSpanElement | null,
    attributesEl: null as HTMLSpanElement | null,
    renderedAttributes: null as unknown,
    hpFillEl: null as HTMLDivElement | null,
    lastTooltipRefreshBucket: null as number | null,

    renderedTarget: null as {target: typeof TargetingManager.selectedTarget, name: string, skulls: number, relation: string, dangerColor?: string, hp: number, aggroOnYou: boolean} | null,

    initialize() {
        this.renderedTarget = null
        this.guiButtons = document.getElementById('gui-buttons')
        this.guiButtons?.classList.remove('has-target-attributes')
        if (this.panel) {
            this.panel.remove()
            this.panel = null
        }

        this.panel = document.createElement('div')
        this.panel.id = 'selectedTargetPanel'
        this.panel.className = 'empty'
        this.panel.insertAdjacentHTML('afterbegin', targetVines)
        this.panel.onmouseenter = (event) => this.onPanelMouseEnter(event)
        this.panel.onmousemove = (event) => this.onPanelMouseMove(event)
        this.panel.onmouseleave = () => this.onPanelMouseLeave()
        this.panel.dataset.clickSound = ''
        this.panel.onclick = (event) => this.onPanelClick(event)

        const hpBlocks = document.createElement('div')
        hpBlocks.className = 'hpBlocks'
        this.hpFillEl = document.createElement('div')
        this.hpFillEl.className = 'hpFill'
        hpBlocks.appendChild(this.hpFillEl)

        this.nameEl = document.createElement('span')
        this.nameEl.className = 'targetName'
        this.skullsEl = document.createElement('span')
        this.skullsEl.className = 'targetSkulls'
        this.skullsEl.setAttribute('aria-hidden', 'true')
        this.skullsEl.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M8 1a6 6 0 0 0-4 10.47V15h2v-2h1v2h2v-2h1v2h2v-3.53A6 6 0 0 0 8 1ZM5.5 6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM8 9l-1 2h2Z"/></svg>'
        this.nameTextEl = document.createElement('span')
        this.nameTextEl.className = 'ui-text-gradient ui-text-gradient--no-shadow'
        this.attributesEl = document.createElement('span')
        this.attributesEl.className = 'targetAttributes'
        this.renderedAttributes = null
        this.nameEl.append(this.nameTextEl, this.skullsEl, this.attributesEl)

        this.panel.appendChild(hpBlocks)
        this.panel.appendChild(this.nameEl)
        document.getElementById('status-panels-host')!.appendChild(this.panel)
    },

    buildTooltipContent(): TooltipOverlayContent | null {
        const target = TargetingManager.selectedTarget
        if (!target) {
            return null
        }

        const gameClass = target.getObjectType() === 'C' && 'className' in target && typeof target.className === 'string'
            ? GameClasses.getByKey(target.className)
            : null
        const gameClassKey = gameClass?.key.toLowerCase() ?? ''
        const classLocalizationKey = gameClassKey ? `classes.${gameClassKey}` : ''
        const localizedClassName = classLocalizationKey ? t(classLocalizationKey) : ''

        const rows: TooltipOverlayRow[] = []
        if (target instanceof Monster) {
            const info = MonsterCatalog.get(target.mobType.id)
            if (info) {
                const categoryKey = `skills.monsterKnowledge.categories.${info.category}`
                const category = t(categoryKey)
                const knowledge = MyPlayer.myCharRef.value?.monsterKnowledge.find(entry => entry.category === info.category)
                rows.push({
                    label: category === categoryKey ? info.category : category,
                    separator: '',
                    value: t('skills.monsterKnowledge.damageBonus', {percent: knowledge?.damageBonusPercent ?? 0}),
                    className: 'ui-tooltip-row--monster-category',
                })
            }
            if (target.huntable && !info?.tags.includes('ANIMAL')) {
                rows.push({
                    value: t('skills.monsterKnowledge.huntable'),
                    className: 'ui-tooltip-row--huntable',
                })
            }
            if (info) {
                for (const tag of info.tags) {
                    const tagKey = `skills.monsterKnowledge.tags.${tag}`
                    const name = t(tagKey)
                    if (tag === 'ANIMAL' && target.huntable) {
                        rows.push({
                            label: name === tagKey ? tag : name,
                            separator: ',',
                            value: t('skills.monsterKnowledge.huntable'),
                            className: 'ui-tooltip-row--huntable ui-tooltip-row--huntable-animal',
                        })
                        continue
                    }
                    rows.push({
                        value: name === tagKey ? tag : name,
                        className: tag === 'UNDEAD' ? 'ui-tooltip-row--undead' : 'ui-tooltip-row--monster-tag',
                    })
                }
            }
            for (const attribute of info?.specialAttributes ?? []) {
                if (!attribute.value) continue
                const isDefense = attribute.type.startsWith('DEFENSE_')
                const changePercent = attribute.value * (isDefense ? 10 : -10)
                rows.push({
                    label: t(`skills.monsterKnowledge.${isDefense ? 'defenseTypes' : 'damageReceived'}.${attribute.type}`),
                    value: `${changePercent > 0 ? '+' : ''}${changePercent} %`,
                    className: attribute.value < 0 ? 'ui-tooltip-row--monster-weakness' : 'ui-tooltip-row--monster-resistance',
                })
            }
            const dangerLevel = Math.max(0, Math.min(3, target.skulls))
            if (dangerLevel > 0) {
                rows.push({
                    value: t(`skills.monsterKnowledge.danger.${dangerLevel}`),
                    className: `ui-tooltip-row--target-danger ui-target-danger--${dangerLevel}`,
                })
            }
        }

        return {
            title: target.getName(),
            classIcon: gameClass ? classIcon(gameClass.key) : undefined,
            titleMeta: gameClass ? (localizedClassName === classLocalizationKey ? gameClass.name : localizedClassName) : null,
            titleClassName: 'ui-tooltip-title--character-name ui-text-gradient',
            titleMetaClassName: gameClassKey
                ? `ui-tooltip-title-meta--character-class ui-text-gradient ui-text-gradient--accent ui-tooltip-title-meta--${gameClassKey}`
                : null,
            rows,
            variant: target.getRelationToMyPlayer() === 'ALLY' ? 'positive' : 'adverse',
        }
    },

    markTooltipRefreshNow() {
        this.lastTooltipRefreshBucket = Math.floor(Date.now() / this.tooltipRefreshIntervalMs)
    },

    onPanelMouseEnter(event: MouseEvent) {
        if (!TargetingManager.selectedTarget || TooltipOverlayManager.pinned) {
            return
        }

        const content = this.buildTooltipContent()
        if (!content) {
            return
        }

        TooltipOverlayManager.showFromEvent({
            ownerKey: this.tooltipOwnerKey,
            event,
            content,
        })
        this.markTooltipRefreshNow()
    },

    onPanelMouseMove(event: MouseEvent) {
        TooltipOverlayManager.moveFromEvent(this.tooltipOwnerKey, event)
    },

    onPanelMouseLeave() {
        if (TooltipOverlayManager.isVisibleFor(this.tooltipOwnerKey)) {
            TooltipOverlayManager.hideOwnerIfNotPinned(this.tooltipOwnerKey)
            this.lastTooltipRefreshBucket = null
        }
    },

    onPanelClick(event: MouseEvent) {
        const content = this.buildTooltipContent()
        if (!content) {
            return
        }

        const didShow = TooltipOverlayManager.togglePinnedFromEvent({
            ownerKey: this.tooltipOwnerKey,
            event,
            content,
        })
        if (!didShow) {
            this.lastTooltipRefreshBucket = null
            return
        }

        this.markTooltipRefreshNow()
    },

    setHasAttributes(hasAttributes: boolean) {
        // Keep height changes local; a variable on :root invalidates the entire UI.
        this.panel?.classList.toggle('has-target-attributes', hasAttributes)
        this.guiButtons?.classList.toggle('has-target-attributes', hasAttributes)
    },

    onFrame(actualTime: number) {
        if (!this.panel || !this.nameEl) return

        const target = TargetingManager.selectedTarget
        if (!target) {
            this.renderedTarget = null
            if (!this.panel.classList.contains('empty')) {
                this.panel.classList.remove('enemy', 'ally', 'neutral', 'has-skulls', 'aggro-on-you')
                this.panel.style.setProperty('--mob-danger', '')
                this.panel.classList.add('empty')
                this.nameTextEl!.textContent = ''
                this.skullsEl!.style.display = 'none'
                this.attributesEl?.replaceChildren()
                this.setHasAttributes(false)
                this.renderedAttributes = null
                this.hpFillEl!.classList.remove('can-transition')
                this.hpFillEl!.style.width = '0%'
            }
            if (TooltipOverlayManager.isVisibleFor(this.tooltipOwnerKey)) {
                TooltipOverlayManager.hideOwner(this.tooltipOwnerKey)
            }
            this.lastTooltipRefreshBucket = null
            return
        }

        const attributes = target instanceof Monster ? MonsterCatalog.get(target.mobType.id)?.specialAttributes : undefined
        if (this.renderedAttributes !== attributes && this.attributesEl) {
            this.renderedAttributes = attributes
            this.attributesEl.replaceChildren()
            for (const attribute of attributes ?? []) {
                if (!attribute.value) continue
                const icon = document.createElement('span')
                icon.className = `affectIcon ${attribute.value > 0 ? 'adverse' : 'positive'}`
                const image = document.createElement('img')
                image.className = 'affectIconImage'
                const kind = attribute.value > 0 ? 'resistance' : 'weakness'
                image.src = `/images/icons/attributes/${attribute.type.toLowerCase()}-${kind}.png`
                image.alt = t(`skills.monsterKnowledge.${attribute.type.startsWith('DEFENSE_') ? 'defenseTypes' : 'physicalTypes'}.${attribute.type}`)
                const level = document.createElement('span')
                level.className = 'affectIconCount'
                level.textContent = String(Math.abs(attribute.value))
                icon.append(image, level)
                this.attributesEl.appendChild(icon)
            }
            this.setHasAttributes(this.attributesEl.childElementCount > 0)
        }
        const previous = this.renderedTarget
        if (!previous) this.panel.classList.remove('empty')
        const skulls = target.getObjectType() === 'M' && 'skulls' in target && typeof target.skulls === 'number' ? target.skulls : 0
        const skullCount = Math.max(0, Math.min(3, skulls))
        if (!previous || previous.skulls !== skullCount) {
            this.panel.classList.toggle('has-skulls', skullCount > 0)
            this.skullsEl!.style.display = skullCount ? '' : 'none'
            this.skullsEl!.className = `targetSkulls ui-target-danger--${skullCount}`
        }
        const name = target.getName()
        if (!previous || previous.name !== name) this.nameTextEl!.textContent = name
        const relation = target.getRelationToMyPlayer()
        const dangerColor = relation === 'ENEMY' && target instanceof Monster
            ? target.dangerColor ?? getRelationColor(relation) : undefined
        if (previous?.dangerColor !== dangerColor) {
            this.panel.style.setProperty('--mob-danger', dangerColor ?? '')
        }
        // Fleeing neutral animals also track the player as their AI target.
        const aggroOnYou = relation === 'ENEMY' && target instanceof Monster && target.aggroOnYou
        if (!previous || previous.aggroOnYou !== aggroOnYou) {
            this.panel.classList.toggle('aggro-on-you', aggroOnYou)
        }
        if (!previous || previous.relation !== relation) {
            this.panel.classList.toggle('enemy', relation === 'ENEMY')
            this.panel.classList.toggle('ally', relation === 'ALLY')
            this.panel.classList.toggle('neutral', relation !== 'ENEMY' && relation !== 'ALLY')
        }
        const hpPercent = Math.max(0, Math.min(100, target.hpPercent ?? 0))
        // Selecting another creature must never interpolate from the previous one's health.
        if (previous?.target !== target || previous.hp !== hpPercent) {
            this.hpFillEl!.classList.toggle('can-transition', previous?.target === target)
            this.hpFillEl!.style.width = `${hpPercent}%`
        }
        if (previous?.target !== target || previous.name !== name || previous.skulls !== skullCount || previous.relation !== relation
            || previous.dangerColor !== dangerColor || previous.hp !== hpPercent || previous.aggroOnYou !== aggroOnYou) {
            this.renderedTarget = {target, name, skulls: skullCount, relation, dangerColor, hp: hpPercent, aggroOnYou}
        }

        if (TooltipOverlayManager.isVisibleFor(this.tooltipOwnerKey)) {
            const currentRefreshBucket = Math.floor(actualTime / this.tooltipRefreshIntervalMs)
            if (this.lastTooltipRefreshBucket === currentRefreshBucket) {
                return
            }

            const content = this.buildTooltipContent()
            if (!content) {
                TooltipOverlayManager.hideOwner(this.tooltipOwnerKey)
                this.lastTooltipRefreshBucket = null
                return
            }

            TooltipOverlayManager.refresh(content)
            this.lastTooltipRefreshBucket = currentRefreshBucket
        }
    }
}
