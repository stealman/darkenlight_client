import { AudioManager } from '@/babylon/audio/audioManager'
import { t } from '@/i18n'
import { ref } from 'vue'

export const GOLD_ICON_URL = '/images/icons/gold-coin.png'

export const GoldManager = {
    size: 32 as number,
    iconBaseSize: 24 as number,
    goldInfoIcon: null as HTMLImageElement | null,
    goldInfoCount: null as HTMLSpanElement | null,

    myGold: 0 as number,
    gold: ref(0),
    displayedGold: 0 as number,
    animationStartDifference: 0 as number,
    iconPulsing: false,

    lastActializationTime: 0 as number,

    formatGoldAmount(amount: number) {
        return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
    },

    initialize() {
        this.iconPulsing = false
        const panel = document.createElement('div')
        panel.id = 'gold-info'
        this.goldInfoCount = document.createElement('span')
        this.goldInfoCount.id = 'gold-info-count'
        this.goldInfoCount.className = 'ui-gold-text-gradient'
        this.goldInfoCount.textContent = this.formatGoldAmount(this.displayedGold)
        this.goldInfoIcon = document.createElement('img')
        this.goldInfoIcon.id = 'gold-info-icon'
        this.goldInfoIcon.src = GOLD_ICON_URL
        this.goldInfoIcon.alt = t('currency.gold')
        panel.append(this.goldInfoCount, this.goldInfoIcon)
        document.getElementById('my-status-currency-host')?.replaceChildren(panel)
        this.setSize(this.size)
    },

    onFrame(time: number) {
        const difference = this.myGold - this.displayedGold
        this.updateIconPulse(time, difference)
        if (difference === 0) {
            this.animationStartDifference = 0
            return
        }

        if (this.animationStartDifference === 0) {
            this.animationStartDifference = Math.abs(difference)
        }

        const remainingDifference = Math.abs(difference)
        const progress = 1 - (remainingDifference / this.animationStartDifference)
        const tickInterval = 50 + (progress * 75)

        if (time - this.lastActializationTime < tickInterval) {
            return
        }

        const step = Math.max(1, Math.floor(remainingDifference * 0.075))
        const direction = difference > 0 ? 1 : -1
        this.displayedGold += direction * step

        if ((direction > 0 && this.displayedGold > this.myGold) || (direction < 0 && this.displayedGold < this.myGold)) {
            this.displayedGold = this.myGold
        }

        if (difference < 0) AudioManager.playGuiTick()
        if (this.goldInfoCount) this.goldInfoCount.textContent = this.formatGoldAmount(this.displayedGold)
        this.lastActializationTime = time
    },

    setSize(size: number) {
        this.size = size
        this.iconBaseSize = Math.max(9, Math.min(13, size * 0.2))

        if (this.goldInfoIcon != null) {
            this.goldInfoIcon.style.width = `var(--hud-currency-icon-size, ${this.iconBaseSize}px)`
            this.goldInfoIcon.style.height = `var(--hud-currency-icon-size, ${this.iconBaseSize}px)`
        }
        if (this.goldInfoCount != null) {
            this.goldInfoCount.style.fontSize = `var(--hud-currency-font-size, ${Math.max(9, Math.min(12, size * 0.2))}px)`
        }
    },

    updateIconPulse(time: number, difference: number) {
        if (this.goldInfoIcon == null) {
            return
        }

        if (difference === 0) {
            if (!this.iconPulsing) return
            this.iconPulsing = false
            this.goldInfoIcon.style.width = `var(--hud-currency-icon-size, ${this.iconBaseSize}px)`
            this.goldInfoIcon.style.height = `var(--hud-currency-icon-size, ${this.iconBaseSize}px)`
            this.goldInfoIcon.style.transform = 'none'
            this.goldInfoIcon.style.opacity = '1'
            return
        }

        this.iconPulsing = true
        const pulse = Math.sin(time * 0.015)
        const opacity = 0.9 + (pulse * 0.1)

        this.goldInfoIcon.style.opacity = `${opacity}`
    },

    setMyGold(amount: number, immediate = false) {
        if (amount !== this.myGold) {
            this.animationStartDifference = Math.abs(amount - this.displayedGold)
        }
        this.myGold = amount
        this.gold.value = amount
        if (immediate) {
            this.displayedGold = amount
            if (this.goldInfoCount) this.goldInfoCount.textContent = this.formatGoldAmount(this.displayedGold)
        }
    }
}
