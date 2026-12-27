import {MyCombatData} from '@/data/myCombatData'
import {t} from '@/i18n'
import {MAX_SUPPRESSION, suppressionDefensePenalty} from '@game/game/mechanics/constants'
import {TooltipOverlayManager as tooltip} from './tooltipOverlayManager'

const owner = 'hud-suppression'
const scale = (points: number) => `scaleX(${points / MAX_SUPPRESSION})`

export class SuppressionBar {
    private readonly bar = document.createElement('span')
    private readonly fill = document.createElement('span')
    private animation?: Animation
    private points = 0

    constructor(panel: HTMLElement) {
        this.bar.id = owner
        this.bar.style.setProperty('--suppression-max', String(MAX_SUPPRESSION))
        this.bar.onmouseenter = event => {
            if (!tooltip.pinned) tooltip.showFromEvent({ownerKey: owner, event, content: this.content()})
        }
        this.bar.onmouseleave = () => tooltip.hideOwner(owner)
        this.bar.appendChild(this.fill)
        panel.appendChild(this.bar)
        this.update()
    }

    private content() {
        const penalty = Math.round(suppressionDefensePenalty(this.points) * 100)
        const [before, after] = t('character.suppressionHint').split('{defense}')
        const defense = document.createElement('span')
        defense.className = 'ui-tooltip-agility'
        defense.textContent = t('character.suppressionDefense')
        return {
            title: t('character.suppression'),
            aboveTrigger: true,
            topRightText: `${this.points} / ${MAX_SUPPRESSION}`,
            description: [before, defense, after],
            rows: [{label: t('character.remainingDefense'), value: `${100 - penalty} %`, separator: ''}],
        }
    }

    update() {
        const {suppression: points, suppressionDecayAt} = MyCombatData
        const previous = this.points
        this.points = points
        this.bar.style.setProperty('--suppression-penalty', String(suppressionDefensePenalty(points)))
        if (tooltip.isVisibleFor(owner)) tooltip.refresh(this.content())

        // Only interpolate to the next confirmed tick. A new blow can arrive midway through it.
        const remaining = suppressionDecayAt - performance.now()
        const gain = points > previous || (points === previous && this.animation?.playState === 'finished')
        const start = points >= previous && this.animation ? getComputedStyle(this.fill).transform : scale(previous)
        this.animation?.cancel()
        this.animation = undefined
        this.fill.style.transform = scale(points)
        if (!points || remaining <= 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return

        const frames: Keyframe[] = [{transform: scale(points)}, {transform: scale(points - 1)}]
        if (gain) {
            frames[0].offset = Math.min(220 / remaining, .5)
            frames.unshift({transform: start, easing: 'ease-out'})
        } else if (points === previous) {
            // A full stats refresh during recovery must not refill the partially drained segment.
            frames[0].transform = start
        }
        this.animation = this.fill.animate(frames, {duration: remaining, fill: 'forwards'})
    }

    dispose() {
        this.animation?.cancel()
        tooltip.hideOwner(owner)
    }
}
