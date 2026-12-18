import Character from '@/babylon/character/character'
import { Item } from '@/data/items/item'
import {getSocketGemColor} from '@/data/items/enchantmentColors'
import { MyPlayer } from '@/data/myPlayer'
import { CharacterManager } from '@/babylon/character/characterManager'
import { CanvasTextUtils } from '@/gui/canvasTextUtils'
import { OverlayManager } from '@/gui/overlay/overlayManager'

const gemSprites = new Map<string, HTMLCanvasElement>()

function getGemSprite(color: string): HTMLImageElement | HTMLCanvasElement | undefined {
    const cached = gemSprites.get(color)
    if (cached) return cached
    const texture = OverlayManager.getItemGainIcon('/images/icons/enchant-socket.png')
    if (!texture?.complete || !texture.naturalWidth) return
    if (color === 'transparent') return texture

    const sprite = document.createElement('canvas')
    const size = texture.naturalWidth
    sprite.width = sprite.height = size
    const ctx = sprite.getContext('2d')
    if (!ctx) return
    ctx.drawImage(texture, 0, 0)
    // The outer 10% of the socket is the gold bezel.
    ctx.globalCompositeOperation = 'color'
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(size / 2, size / 2, size * 0.4, 0, Math.PI * 2)
    ctx.fill()
    gemSprites.set(color, sprite)
    return sprite
}

export class ItemGainNumber {
    tgtCharacter: Character
    text: string
    iconUrl: string | null
    bottomColor: string
    createdAt: number
    expiresAt: number
    static ttl: number = 2000

    constructor(character: Character, text: string, iconUrl: string | null, startTime: number, readonly color = '#f0f0f0',
                readonly openEnchantSlots = 0, private readonly filledSlotColors: readonly string[] = []) {
        this.tgtCharacter = character
        this.text = text
        this.iconUrl = iconUrl
        this.bottomColor = CanvasTextUtils.getDarkenedColor(color)
        this.createdAt = startTime
        this.expiresAt = startTime + ItemGainNumber.ttl
    }

    static fromCharacter(character: Character, quantity: number, item: Item, time: number = Date.now()): ItemGainNumber | null {
        if (quantity <= 0) {
            return null
        }
        const itemWithImageUrl = item as Item & { imageUrl?: string | null }
        const itemIconUrl = itemWithImageUrl.imageUrl || item.imgUrl || null
        const customEnchantments = item.customEnchantments
        const theme = customEnchantments.length ? getComputedStyle(document.documentElement) : null
        const filledSlotColors = customEnchantments.map(kind => {
            const token = getSocketGemColor(kind)
            const channels = token && theme?.getPropertyValue(token).trim()
            return channels ? `rgb(${channels})` : 'transparent'
        })
        return new ItemGainNumber(character, `${Math.floor(quantity)}`, itemIconUrl, time, undefined, item.openEnchantSlots, filledSlotColors)
    }

    render(ctx: CanvasRenderingContext2D) {
        if (this.tgtCharacter !== MyPlayer.myChar && !CharacterManager.characters.has(this.tgtCharacter.id)) {
            return
        }

        const pos = this.tgtCharacter.getNameTextNodeScreenPosition()
        if (!pos) {
            return
        }

        const now = Date.now()
        const tightText = Math.abs(OverlayManager.letterSpacingFix) > 0
        const spacingFix = OverlayManager.letterSpacingFix
        const textWidth = CanvasTextUtils.getTextWidth(ctx, this.text, tightText, spacingFix)
        const remaining = Math.max(0, Math.min(ItemGainNumber.ttl, this.expiresAt - now))
        const progress = 1 - remaining / ItemGainNumber.ttl
        const alpha = progress <= 0.35 ? 1 : Math.max(0, 1 - (progress - 0.35) / 0.5)
        const riseProgress = 1 - Math.pow(2, -6 * progress)

        const x = pos.x
        const y = pos.y - (22 + riseProgress * 34) / window.devicePixelRatio
        const icon = OverlayManager.getItemGainIcon(this.iconUrl)
        const hasIcon = !!icon && icon.complete && icon.naturalWidth > 0
        const iconSize = OverlayManager.fontSize + 12
        const iconGap = 4
        const totalWidth = textWidth + (hasIcon ? iconSize + iconGap : 0)
        const blockStartX = -totalWidth / 2
        const textStartX = blockStartX + (hasIcon ? iconSize + iconGap : 0)
        const popScale = OverlayManager.getOverlayPopScale(this.createdAt, now)

        ctx.save()
        ctx.translate(x, y)
        ctx.scale(popScale, popScale)
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)'
        ctx.lineWidth = 3
        const fillGradient = ctx.createLinearGradient(0, -OverlayManager.fontSize * 0.75, 0, OverlayManager.fontSize * 0.25)
        fillGradient.addColorStop(0, this.color)
        fillGradient.addColorStop(1, this.bottomColor)
        ctx.fillStyle = fillGradient
        ctx.globalAlpha = alpha

        if (hasIcon) {
            ctx.drawImage(icon, blockStartX, -2 - iconSize / 2, iconSize, iconSize)
            if (this.openEnchantSlots || this.filledSlotColors.length) {
                ctx.save()
                const radius = Math.max(2, iconSize * 0.08)
                ctx.lineWidth = 1
                for (let slot = 0; slot < this.openEnchantSlots + this.filledSlotColors.length; slot++) {
                    const px = blockStartX + radius + slot * (2 * radius + 1)
                    const py = -2 + iconSize / 2 - radius
                    const color = this.filledSlotColors[slot]
                    const gem = color ? getGemSprite(color) : undefined
                    if (gem) {
                        ctx.drawImage(gem, px - radius, py - radius, 2 * radius, 2 * radius)
                        continue
                    }
                    ctx.beginPath()
                    ctx.arc(px, py, radius, 0, Math.PI * 2)
                    ctx.strokeStyle = color ? '#151515' : '#c9a868'
                    ctx.fillStyle = color ?? '#151515'
                    ctx.fill()
                    ctx.stroke()
                }
                ctx.restore()
            }
        }

        if (tightText) {
            ctx.textAlign = 'left'
            let cursorX = textStartX
            for (const ch of this.text) {
                ctx.strokeText(ch, cursorX, 0)
                cursorX += ctx.measureText(ch).width + spacingFix
            }
            CanvasTextUtils.drawText(ctx, this.text, textStartX, 0, true, spacingFix)
        } else {
            ctx.textAlign = 'center'
            const textCenterX = textStartX + textWidth / 2
            ctx.strokeText(this.text, textCenterX, 0)
            ctx.fillText(this.text, textCenterX, 0)
        }

        ctx.restore()
    }
}
