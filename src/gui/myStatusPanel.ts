import { createStatusBarBlocks } from './statusBarBlocks'
import { classIcon } from './classIcon'
import { MyPlayer } from '@/data/myPlayer'
import { ClientAffectGroup } from '@/data/affects'
import { TooltipOverlayContent, TooltipOverlayManager } from '@/gui/tooltipOverlayManager'
import { getLocale, t } from '@/i18n'
import { getMealBonusRows } from '@/data/items/mealBonuses'
import { Settings } from '@/settings/settings'

class HudResource {
    private static sprite?: HTMLImageElement
    private readonly canvas: HTMLCanvasElement
    private context?: CanvasRenderingContext2D | null
    private current = NaN
    private maximum = NaN
    private lastChangeAt = 0

    constructor(private readonly element: HTMLElement) {
        this.canvas = element.querySelector('.hud-current canvas')!
        element.onmouseenter = event => MyStatusPanel.onMyStatusMouseEnter(event)
        element.onmousemove = event => MyStatusPanel.onMyStatusMouseMove(event)
        element.onmouseleave = () => MyStatusPanel.onMyStatusMouseLeave()
        element.dataset.clickSound = ''
        element.onclick = event => MyStatusPanel.onMyStatusClick(event)
    }

    update(current: number, maximum: number, now: number) {
        if (this.current === current && this.maximum === maximum) return
        // Only step isolated regen ticks. A small gain during a hit can still have a long way to travel.
        const gain = current - this.current
        const fineRegen = maximum === this.maximum && gain > 0 && gain <= maximum * 0.005 && now - this.lastChangeAt >= 500
        this.element.classList.toggle('fine-regen', fineRegen)
        this.lastChangeAt = now
        const percent = maximum > 0 ? Math.max(0, Math.min(100, current / maximum * 100)) : 0
        this.element.style.setProperty('--hud-level', percent + '%')
        if (this.element.id === 'hud-hp') this.element.classList.toggle('critical', percent <= 20)
        this.current = current
        this.maximum = maximum
    }

    drawCurrent(tick: number) {
        if (this.current <= 0 || this.maximum <= 0) return
        if (!HudResource.sprite) {
            HudResource.sprite = new Image()
            HudResource.sprite.src = '/images/gui/potion-current.webp'
        }
        const sprite = HudResource.sprite
        if (!sprite.complete || !sprite.naturalHeight) return
        if (this.context === undefined) this.context = this.canvas.getContext('2d')
        if (!this.context) return
        const {width, height} = this.canvas
        const frame = tick % (sprite.naturalHeight / height)
        this.context.clearRect(0, 0, width, height)
        this.context.drawImage(sprite, 0, frame * height, width, height, 0, 0, width, height)
    }
}

export const MyStatusPanel = {
    myStatusTooltipOwnerKey: 'my-status-panel' as string,
    tooltipRefreshIntervalMs: 250 as number,
    resources: null as {dock: HTMLElement, hp: HudResource, mp: HudResource, st: HudResource, hasMana?: boolean, flowTick?: number} | null,
    panel: null as HTMLDivElement | null,
    bodyEl: null as HTMLDivElement | null,
    nameEl: null as HTMLSpanElement | null,
    hpBlockEls: [] as HTMLDivElement[],
    hpFillEls: [] as HTMLDivElement[],
    stBarEl: null as HTMLDivElement | null,
    stBlockEls: [] as HTMLDivElement[],
    stFillEls: [] as HTMLDivElement[],
    mpBarEl: null as HTMLDivElement | null,
    mpBlockEls: [] as HTMLDivElement[],
    mpFillEls: [] as HTMLDivElement[],

    // Affects
    affectsRowEl: null as HTMLDivElement | null,
    affectsIconsEl: null as HTMLDivElement | null,
    adverseIconsEl: null as HTMLDivElement | null,
    affectIconEls: new Map<number, HTMLDivElement>(),
    hoveredAffectGroupId: null as number | null,
    lastTooltipRefreshBucket: null as number | null,

    renderedBars: null as {hp: number, st: number, mp: number, hasMana: boolean} | null,

    initialize() {
        this.renderedBars = null
        if (this.panel) {
            this.panel.remove()
            this.panel = null
        }

        this.panel = document.createElement('div')
        this.panel.id = 'myStatusPanel'
        this.panel.style.display = 'none'

        this.bodyEl = document.createElement('div')
        this.bodyEl.className = 'myStatusPanelBody'
        this.bodyEl.onmouseenter = (event) => this.onMyStatusMouseEnter(event)
        this.bodyEl.onmousemove = (event) => this.onMyStatusMouseMove(event)
        this.bodyEl.onmouseleave = () => this.onMyStatusMouseLeave()
        this.bodyEl.dataset.clickSound = ''
        this.bodyEl.onclick = (event) => this.onMyStatusClick(event)

        const {container: hpBlocks, blocks: hpBlockEls, fills: hpFillEls} = createStatusBarBlocks('hpBlocks', 'hpBlock', 'hpFill')
        this.hpBlockEls = hpBlockEls
        this.hpFillEls = hpFillEls

        this.nameEl = document.createElement('span')
        this.nameEl.className = 'myName ui-text-gradient ui-text-gradient--no-shadow'

        const hpRow = document.createElement('div')
        hpRow.className = 'statusRow statusRowMain'
        hpRow.appendChild(hpBlocks)
        hpRow.appendChild(this.nameEl)
        const currencyHost = document.createElement('div')
        currencyHost.id = 'my-status-currency-host'
        hpRow.appendChild(currencyHost)

        const secondaryRow = document.createElement('div')
        secondaryRow.className = 'statusRow statusRowSecondary'

        const stBar = document.createElement('div')
        stBar.className = 'secondaryBar staminaBar'
        this.stBarEl = stBar

        const {container: stBlocks, blocks: stBlockEls, fills: stFillEls} = createStatusBarBlocks('secondaryBlocks', 'secondaryBlock', 'secondaryBlockFill')
        this.stBlockEls = stBlockEls
        this.stFillEls = stFillEls

        stBar.appendChild(stBlocks)

        this.mpBarEl = document.createElement('div')
        this.mpBarEl.className = 'secondaryBar manaBar'

        const {container: mpBlocks, blocks: mpBlockEls, fills: mpFillEls} = createStatusBarBlocks('secondaryBlocks', 'secondaryBlock', 'secondaryBlockFill')
        this.mpBlockEls = mpBlockEls
        this.mpFillEls = mpFillEls

        this.mpBarEl.appendChild(mpBlocks)

        secondaryRow.appendChild(stBar)
        secondaryRow.appendChild(this.mpBarEl)

        this.affectsRowEl = document.createElement('div')
        this.affectsRowEl.className = 'statusRowAffects'

        this.affectsIconsEl = document.createElement('div')
        this.affectsIconsEl.className = 'affectsIcons affectsIcons--positive'
        this.adverseIconsEl = document.createElement('div')
        this.adverseIconsEl.className = 'affectsIcons affectsIcons--adverse'
        this.affectIconEls.clear()

        this.affectsRowEl.appendChild(this.affectsIconsEl)
        this.affectsRowEl.appendChild(this.adverseIconsEl)

        this.bodyEl.appendChild(hpRow)
        this.bodyEl.appendChild(secondaryRow)
        this.panel.appendChild(this.bodyEl)
        this.panel.appendChild(this.affectsRowEl)
        const partyHost = document.createElement('div')
        partyHost.id = 'party-panel-host'
        this.panel.appendChild(partyHost)
        document.getElementById('status-panels-host')!.appendChild(this.panel)
        this.lastTooltipRefreshBucket = null
        TooltipOverlayManager.initialize()
        this.resources = {
            dock: document.getElementById('hud-dock')!,
            hp: new HudResource(document.getElementById('hud-hp')!),
            mp: new HudResource(document.getElementById('hud-mp')!),
            st: new HudResource(document.getElementById('hud-st')!),
        }
        this.refreshAffectGroups()
    },

    setCharacter(name: string, classKey: string) {
        if (this.nameEl) {
            this.nameEl.textContent = name
        }
        this.bodyEl?.style.setProperty('--hud-class-icon', `url("${classIcon(classKey)}")`)
    },

    refreshAffectGroups() {
        if (!this.affectsRowEl || !this.affectsIconsEl || !this.adverseIconsEl) {
            return
        }

        const affectGroups = Array.isArray(MyPlayer.affectGroups) ? MyPlayer.affectGroups as ClientAffectGroup[] : []
        const sortedAffectGroups = [...affectGroups]
            .sort((a, b) => Number(a.isAdverse()) - Number(b.isAdverse()))

        this.affectsRowEl.style.display = sortedAffectGroups.length > 0 ? 'flex' : 'none'
        const affectGroupIds = new Set(sortedAffectGroups.map((affectGroup) => affectGroup.id))

        for (const [affectId, iconEl] of this.affectIconEls) {
            if (affectGroupIds.has(affectId)) {
                continue
            }

            iconEl.remove()
            this.affectIconEls.delete(affectId)

            if (this.hoveredAffectGroupId === affectId) {
                this.hoveredAffectGroupId = null
                TooltipOverlayManager.hide()
            }
        }

        const firstAdverseAffectId = sortedAffectGroups.find((affectGroup) => affectGroup.isAdverse())?.id ?? null

        for (const affectGroup of sortedAffectGroups) {
            let iconEl = this.affectIconEls.get(affectGroup.id)
            if (!iconEl) {
                iconEl = this.createAffectIconEl(affectGroup)
                this.affectIconEls.set(affectGroup.id, iconEl)
            }
            this.updateAffectIconEl(iconEl, affectGroup, affectGroup.id === firstAdverseAffectId)
            const row = affectGroup.isAdverse() ? this.adverseIconsEl : this.affectsIconsEl
            row.appendChild(iconEl)
        }
    },

    createAffectIconEl(affectGroup: ClientAffectGroup) {
        const iconEl = document.createElement('div')
        iconEl.className = 'affectIcon'
        iconEl.onmouseenter = (event) => this.onAffectIconMouseEnter(affectGroup.id, event)
        iconEl.onmousemove = (event) => this.onAffectIconMouseMove(affectGroup.id, event)
        iconEl.onmouseleave = () => this.onAffectIconMouseLeave(affectGroup.id)
        iconEl.dataset.clickSound = ''
        iconEl.onclick = (event) => this.onAffectIconClick(affectGroup.id, event)

        const imageEl = document.createElement('img')
        imageEl.className = 'affectIconImage'
        imageEl.alt = ''
        iconEl.appendChild(imageEl)

        return iconEl
    },

    updateAffectIconEl(iconEl: HTMLDivElement, affectGroup: ClientAffectGroup, isFirstAdverse: boolean) {
        iconEl.dataset.affectId = affectGroup.id.toString()
        iconEl.classList.toggle('adverse', affectGroup.isAdverse())
        iconEl.classList.toggle('positive', !affectGroup.isAdverse())
        iconEl.classList.toggle('firstAdverse', isFirstAdverse)

        const imageEl = iconEl.querySelector('.affectIconImage') as HTMLImageElement | null
        if (imageEl) {
            const iconUrl = affectGroup.getImageUrl()
            if (imageEl.getAttribute('src') !== iconUrl) imageEl.src = iconUrl
            imageEl.style.display = iconUrl ? 'block' : 'none'
        }

        let countEl = iconEl.querySelector('.affectIconCount') as HTMLSpanElement | null
        const badgeLabel = affectGroup.getIconBadgeLabel()
        if (badgeLabel !== null) {
            if (!countEl) {
                countEl = document.createElement('span')
                countEl.className = 'affectIconCount'
                iconEl.appendChild(countEl)
            }
            countEl.textContent = badgeLabel
            return
        }

        countEl?.remove()
    },
    getAffectGroupById(affectGroupId: number) {
        return MyPlayer.affectGroups.find((affectGroup) => affectGroup.id === affectGroupId) ?? null
    },
    buildAffectTooltipContent(affectGroup: ClientAffectGroup, actualTime: number = Date.now()): TooltipOverlayContent {
        const rows = []
        if (affectGroup.id === 3) {
            const restingPower = affectGroup.af.find((affect) => affect.data[0] === 3)?.data[2] ?? affectGroup.p
            const restingRegenerationBonuses = [
                {labelKey: 'affects.healthRegeneration', basePercent: 100},
                {labelKey: 'affects.manaRegeneration', basePercent: 500},
                {labelKey: 'affects.staminaRegeneration', basePercent: 200},
            ]

            for (const bonus of restingRegenerationBonuses) {
                rows.push({
                    label: t(bonus.labelKey),
                    value: t('affects.restingRegenerationValue', {
                        total: Math.round(bonus.basePercent * restingPower),
                    }),
                    separator: '',
                })
            }
        }

        if (affectGroup.id === 2) {
            const meal = affectGroup.af.find(affect => affect.data[0] === 2)?.meal
            if (meal) rows.push(...getMealBonusRows(meal, false))
        }

        return {
            title: affectGroup.getLocalizedName(),
            titleMeta: affectGroup.getPowerLabel(),
            topRightText: affectGroup.shouldDisplayDuration()
                ? affectGroup.getFormattedRemainingDuration(actualTime)
                : null,
            description: affectGroup.getLocalizedDescription(),
            variant: affectGroup.isAdverse() ? 'adverse' : 'positive',
            rows,
        }
    },
    buildMyStatusTooltipContent(): TooltipOverlayContent {
        const myChar = MyPlayer.myChar
        const regen = (rate?: number) => rate == null ? '' :
            ' (+' + (myChar.dead ? 0 : rate).toLocaleString(getLocale(), {maximumFractionDigits: 2}) + '/s)'
        const gameClass = myChar?.gameClass
        const gameClassKey = gameClass?.key.toLowerCase() ?? ''
        const classLocalizationKey = gameClassKey ? `classes.${gameClassKey}` : ''
        const localizedClassName = classLocalizationKey ? t(classLocalizationKey) : ''
        const rows = [
            {
                label: t('common.health'),
                className: 'ui-tooltip-row--health',
                value: `${Math.max(0, myChar?.hp ?? 0)} / ${Math.max(0, myChar?.maxHp ?? 0)}${regen(myChar?.regen?.hp)}`,
            },
            {
                label: t('common.stamina'),
                className: 'ui-tooltip-row--stamina',
                value: `${Math.max(0, myChar?.st ?? 0)} / ${Math.max(0, myChar?.maxSt ?? 0)}${regen(myChar?.regen?.st)}`,
            },
        ]

        if ((myChar?.maxMp ?? 0) > 0) {
            rows.splice(1, 0, {
                label: t('common.mana'),
                className: 'ui-tooltip-row--mana',
                value: `${Math.round(Math.max(0, myChar?.mp ?? 0))} / ${Math.round(Math.max(0, myChar?.maxMp ?? 0))}${regen(myChar?.regen?.mp)}`,
            })
        }

        return {
            title: gameClass ? (localizedClassName === classLocalizationKey ? gameClass.name : localizedClassName) : '',
            classIcon: gameClass ? classIcon(gameClass.key) : undefined,
            titleClassName: gameClassKey
                ? `ui-tooltip-title-meta--character-class ui-text-gradient ui-text-gradient--accent ui-tooltip-title-meta--${gameClassKey}`
                : null,
            rows,
        }
    },
    markTooltipRefreshNow() {
        this.lastTooltipRefreshBucket = Math.floor(Date.now() / this.tooltipRefreshIntervalMs)
    },
    onMyStatusMouseEnter(event: MouseEvent) {
        if (!MyPlayer.myChar || TooltipOverlayManager.pinned) {
            return
        }

        TooltipOverlayManager.showFromEvent({
            ownerKey: this.myStatusTooltipOwnerKey,
            event,
            content: this.buildMyStatusTooltipContent(),
        })
        this.markTooltipRefreshNow()
    },
    onMyStatusMouseMove(event: MouseEvent) {
        TooltipOverlayManager.moveFromEvent(this.myStatusTooltipOwnerKey, event)
    },
    onMyStatusMouseLeave() {
        if (TooltipOverlayManager.isPinnedFor(this.myStatusTooltipOwnerKey)) {
            return
        }

        if (TooltipOverlayManager.isVisibleFor(this.myStatusTooltipOwnerKey)) {
            TooltipOverlayManager.hideOwnerIfNotPinned(this.myStatusTooltipOwnerKey)
            this.lastTooltipRefreshBucket = null
        }
    },
    onMyStatusClick(event: MouseEvent) {
        if (!MyPlayer.myChar) {
            return
        }

        const didShow = TooltipOverlayManager.togglePinnedFromEvent({
            ownerKey: this.myStatusTooltipOwnerKey,
            event,
            content: this.buildMyStatusTooltipContent(),
        })
        if (!didShow) {
            this.lastTooltipRefreshBucket = null
            return
        }

        this.markTooltipRefreshNow()
    },
    onAffectIconMouseEnter(affectGroupId: number, event: MouseEvent) {
        if (TooltipOverlayManager.pinned) {
            return
        }

        const affectGroup = this.getAffectGroupById(affectGroupId)
        if (!affectGroup) {
            return
        }

        this.hoveredAffectGroupId = affectGroupId
        TooltipOverlayManager.showFromEvent({
            ownerKey: affectGroupId.toString(),
            event,
            content: this.buildAffectTooltipContent(affectGroup),
        })
        this.markTooltipRefreshNow()
    },
    onAffectIconMouseMove(affectGroupId: number, event: MouseEvent) {
        if (this.hoveredAffectGroupId !== affectGroupId) {
            return
        }

        TooltipOverlayManager.moveFromEvent(affectGroupId.toString(), event)
    },
    onAffectIconMouseLeave(affectGroupId: number) {
        if (TooltipOverlayManager.isPinnedFor(affectGroupId.toString())) {
            return
        }

        if (this.hoveredAffectGroupId === affectGroupId) {
            this.hoveredAffectGroupId = null
        }

        if (TooltipOverlayManager.isVisibleFor(affectGroupId.toString())) {
            TooltipOverlayManager.hideOwnerIfNotPinned(affectGroupId.toString())
            this.lastTooltipRefreshBucket = null
        }
    },
    onAffectIconClick(affectGroupId: number, event: MouseEvent) {
        const affectGroup = this.getAffectGroupById(affectGroupId)
        if (!affectGroup) {
            return
        }

        const ownerKey = affectGroupId.toString()
        const didShow = TooltipOverlayManager.togglePinnedFromEvent({
            ownerKey,
            event,
            content: this.buildAffectTooltipContent(affectGroup),
        })
        if (!didShow) {
            this.hoveredAffectGroupId = null
            this.lastTooltipRefreshBucket = null
            return
        }

        this.hoveredAffectGroupId = affectGroupId
        this.markTooltipRefreshNow()
    },
    renderPhoneBars() {
        const hpPercent = MyPlayer.myChar.maxHp > 0 ? Math.max(0, Math.min(100, MyPlayer.myChar.hp / MyPlayer.myChar.maxHp * 100)) : 0
        const stPercent = MyPlayer.myChar.maxSt > 0 ? Math.max(0, Math.min(100, MyPlayer.myChar.st / MyPlayer.myChar.maxSt * 100)) : 0
        const mpPercent = MyPlayer.myChar.maxMp > 0 ? Math.max(0, Math.min(100, MyPlayer.myChar.mp / MyPlayer.myChar.maxMp * 100)) : 0
        const hasMana = MyPlayer.myChar.maxMp > 0
        const secondarySegmentCount = hasMana ? 5 : 10
        const secondarySegmentSize = 100 / secondarySegmentCount

        const previous = this.renderedBars
        const modeChanged = !previous || previous.hasMana !== hasMana
        if (!previous || previous.hp !== hpPercent) {
            for (let i = 0; i < 10; i++) {
                const start = i * 10
                const within = hpPercent - start
                const fillPct = Math.max(0, Math.min(10, within)) * 10 // 0..100

                const fillEl = this.hpFillEls[i]
                fillEl.style.width = `${fillPct}%`
            }
        }

        if (!previous || previous.st !== stPercent || modeChanged) {
            for (let i = 0; i < 10; i++) {
                const fillEl = this.stFillEls[i]
                if (i >= secondarySegmentCount) {
                    fillEl.style.width = '0%'
                    fillEl.style.filter = ''
                    fillEl.style.boxShadow = ''
                    continue
                }

                const start = i * secondarySegmentSize
                const within = stPercent - start
                const fillPct = Math.max(0, Math.min(secondarySegmentSize, within)) / secondarySegmentSize * 100
                const thresholdOverlap = Math.max(0, Math.min(20, start + secondarySegmentSize) - start)
                const isThresholdSegment = thresholdOverlap > 0
                const endsAtThreshold = Math.abs((start + secondarySegmentSize) - 20) < 0.001
                fillEl.style.width = `${fillPct}%`
                fillEl.style.filter = isThresholdSegment ? 'saturate(1.15) brightness(0.7) hue-rotate(-18deg)' : ''
                fillEl.style.boxShadow = endsAtThreshold ? 'inset -1px 0 0 rgba(255, 210, 160, 0.55)' : ''
            }
        }

        if (!previous || previous.mp !== mpPercent || modeChanged) {
            for (let i = 0; i < 10; i++) {
                const fillEl = this.mpFillEls[i]
                if (i >= secondarySegmentCount) {
                    fillEl.style.width = '0%'
                    continue
                }

                const start = i * secondarySegmentSize
                const within = mpPercent - start
                const fillPct = Math.max(0, Math.min(secondarySegmentSize, within)) / secondarySegmentSize * 100
                fillEl.style.width = `${fillPct}%`
            }
        }

        if (modeChanged) {
            this.mpBarEl!.style.display = hasMana ? 'block' : 'none'
            this.stBarEl!.classList.toggle('fullWidth', !hasMana)
            this.stBarEl!.classList.toggle('halfSegments', hasMana)
            this.mpBarEl!.classList.toggle('halfSegments', hasMana)
        }

        if (!previous || previous.hp !== hpPercent || previous.st !== stPercent || previous.mp !== mpPercent || modeChanged) {
            this.renderedBars = {hp: hpPercent, st: stPercent, mp: mpPercent, hasMana}
        }
    },

    onFrame(actualTime: number) {
        const player = MyPlayer.myChar
        if (!this.panel || !this.nameEl || !player || !this.stBarEl || !this.mpBarEl) return

        const resources = this.resources
        if (resources && Settings.deviceType !== 'PHONE') {
            const hasMana = player.maxMp > 0
            if (resources.hasMana !== hasMana) {
                resources.dock.classList.toggle('has-mana', hasMana)
                resources.hasMana = hasMana
            }
            const hud = Settings.hud
            if (hud.hp) resources.hp.update(player.hp, player.maxHp, actualTime)
            if (hud.st) resources.st.update(player.st, player.maxSt, actualTime)
            if (hasMana && hud.mp) resources.mp.update(player.mp, player.maxMp, actualTime)

            // Both flasks share the game clock. Skip missed frames instead of queuing work.
            const tick = Math.floor(actualTime / 100)
            if (hud.flow && tick !== resources.flowTick && !Settings.isDetalLevelLow() && !document.hidden
                && resources.dock.parentElement!.style.display !== 'none') {
                resources.flowTick = tick
                if (hud.hp) resources.hp.drawCurrent(tick)
                if (hasMana && hud.mp) resources.mp.drawCurrent(tick + 17)
                if (!hasMana && hud.st) resources.st.drawCurrent(tick + 17)
            }
        } else if (!resources || Settings.hud.player) {
            this.renderPhoneBars()
        }

        if (TooltipOverlayManager.visible && TooltipOverlayManager.ownerKey === this.myStatusTooltipOwnerKey) {
            const currentRefreshBucket = Math.floor(actualTime / this.tooltipRefreshIntervalMs)
            if (this.lastTooltipRefreshBucket === currentRefreshBucket) {
                return
            }

            TooltipOverlayManager.refresh(this.buildMyStatusTooltipContent())
            this.lastTooltipRefreshBucket = currentRefreshBucket
            return
        }

        const tooltipAffectId = Number(TooltipOverlayManager.ownerKey)
        if (TooltipOverlayManager.visible && Number.isFinite(tooltipAffectId)) {
            const affectGroup = this.getAffectGroupById(tooltipAffectId)
            if (!affectGroup) {
                TooltipOverlayManager.hide()
                this.lastTooltipRefreshBucket = null
                return
            }

            if (!affectGroup.shouldDisplayDuration()) {
                return
            }

            const currentRefreshBucket = Math.floor(actualTime / this.tooltipRefreshIntervalMs)
            if (this.lastTooltipRefreshBucket === currentRefreshBucket) {
                return
            }

            TooltipOverlayManager.refresh(this.buildAffectTooltipContent(affectGroup, actualTime))
            this.lastTooltipRefreshBucket = currentRefreshBucket
            return
        }

        this.lastTooltipRefreshBucket = null
    }
}
