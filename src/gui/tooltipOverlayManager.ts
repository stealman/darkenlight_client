export type TooltipOverlayRow = {
    icon?: HTMLElement
    label?: string
    value: string
    separator?: string
    className?: string | null
}

export type TooltipOverlayContent = {
    title: string
    titleColor?: string
    aboveTrigger?: boolean
    classIcon?: string
    titleAction?: {icon: string, label: string, onClick: () => void}
    titleMeta?: string | null
    titleClassName?: string | null
    titleMetaClassName?: string | null
    topRightText?: string | null
    topRightMeta?: string | null
    description?: string | (string | HTMLElement)[] | null
    rows?: TooltipOverlayRow[]
    variant?: 'neutral' | 'positive' | 'adverse'
}

type ShowTooltipOptions = {
    pinned?: boolean
    ownerKey?: string | null
    triggerEl?: HTMLElement | null
}

type EventTooltipOptions = {
    ownerKey: string
    event: MouseEvent
    content: TooltipOverlayContent
    pinned?: boolean
}

const TOOLTIP_OFFSET_X = 24
const TOOLTIP_OFFSET_Y = 24
const TOOLTIP_VIEWPORT_PADDING = 8

export const TooltipOverlayManager = {
    rootEl: null as HTMLDivElement | null,
    titleEl: null as HTMLDivElement | null,
    titleActionEl: null as HTMLButtonElement | null,
    actionsEl: null as HTMLDivElement | null,
    titleMetaEl: null as HTMLSpanElement | null,
    topRightEl: null as HTMLDivElement | null,
    topRightTextEl: null as HTMLSpanElement | null,
    topRightMetaEl: null as HTMLSpanElement | null,
    descriptionEl: null as HTMLDivElement | null,
    rowsEl: null as HTMLDivElement | null,
    visible: false,
    pinned: false,
    ownerKey: null as string | null,
    triggerEl: null as HTMLElement | null,
    pointerX: 0,
    pointerY: 0,
    content: null as TooltipOverlayContent | null,

    initialize() {
        if (this.rootEl) {
            return
        }

        const rootEl = document.createElement('div')
        rootEl.id = 'uiTooltipOverlay'
        rootEl.className = 'ui-tooltip-overlay'
        rootEl.style.display = 'none'

        const headerEl = document.createElement('div')
        headerEl.className = 'ui-tooltip-header'

        const titleWrapEl = document.createElement('div')
        titleWrapEl.className = 'ui-tooltip-title-wrap'

        const titleEl = document.createElement('div')
        titleEl.className = 'ui-tooltip-title'

        const titleMetaEl = document.createElement('span')
        titleMetaEl.className = 'ui-tooltip-title-meta'

        const titleActionEl = document.createElement('button')
        titleActionEl.type = 'button'
        titleActionEl.className = 'ui-tooltip-title-action'
        titleActionEl.style.display = 'none'
        const actionIcon = document.createElement('img')
        actionIcon.alt = ''
        titleActionEl.appendChild(actionIcon)
        titleActionEl.onclick = event => {
            event.stopPropagation()
            const action = this.content?.titleAction
            if (!action) return
            this.hide()
            action.onClick()
        }

        titleWrapEl.appendChild(titleEl)
        titleWrapEl.appendChild(titleMetaEl)

        const actionsEl = document.createElement('div')
        actionsEl.className = 'ui-tooltip-actions'
        actionsEl.style.display = 'none'
        actionsEl.appendChild(titleActionEl)

        const topRightEl = document.createElement('div')
        topRightEl.className = 'ui-tooltip-top-right'

        const topRightTextEl = document.createElement('span')
        topRightTextEl.className = 'ui-tooltip-top-right-text'

        const topRightMetaEl = document.createElement('span')
        topRightMetaEl.className = 'ui-tooltip-top-right-meta'

        topRightEl.appendChild(topRightTextEl)
        topRightEl.appendChild(topRightMetaEl)

        headerEl.appendChild(titleWrapEl)
        headerEl.appendChild(topRightEl)

        const descriptionEl = document.createElement('div')
        descriptionEl.className = 'ui-tooltip-description'

        const rowsEl = document.createElement('div')
        rowsEl.className = 'ui-tooltip-rows'

        rootEl.appendChild(headerEl)
        rootEl.appendChild(actionsEl)
        rootEl.appendChild(descriptionEl)
        rootEl.appendChild(rowsEl)

        document.body.appendChild(rootEl)
        document.addEventListener('pointerdown', this.onDocumentPointerDown, true)
        document.addEventListener('keydown', this.onDocumentKeyDown)
        window.addEventListener('blur', this.hide)

        this.rootEl = rootEl
        this.titleEl = titleEl
        this.titleActionEl = titleActionEl
        this.actionsEl = actionsEl
        this.titleMetaEl = titleMetaEl
        this.topRightEl = topRightEl
        this.topRightTextEl = topRightTextEl
        this.topRightMetaEl = topRightMetaEl
        this.descriptionEl = descriptionEl
        this.rowsEl = rowsEl
    },

    show(content: TooltipOverlayContent, x: number, y: number, options: ShowTooltipOptions = {}) {
        this.initialize()
        if (!this.rootEl || !this.titleEl || !this.descriptionEl || !this.rowsEl) {
            return
        }

        this.visible = true
        this.pinned = options.pinned === true
        this.ownerKey = options.ownerKey ?? null
        this.triggerEl = options.triggerEl ?? null
        this.pointerX = x
        this.pointerY = y
        this.content = content

        this.renderContent(content)
        this.rootEl.style.display = 'flex'
        this.positionAt(x, y)
    },

    hide: () => {
        if (!TooltipOverlayManager.rootEl) {
            return
        }

        TooltipOverlayManager.visible = false
        TooltipOverlayManager.pinned = false
        TooltipOverlayManager.ownerKey = null
        TooltipOverlayManager.triggerEl = null
        TooltipOverlayManager.content = null
        TooltipOverlayManager.rootEl.style.display = 'none'
    },

    refresh(content?: TooltipOverlayContent | null) {
        if (!this.visible || !this.rootEl) {
            return
        }

        if (content) {
            this.content = content
            this.renderContent(content)
        } else if (this.content) {
            this.renderContent(this.content)
        }

        this.positionAt(this.pointerX, this.pointerY)
    },

    positionAt(x: number, y: number) {
        if (!this.rootEl) {
            return
        }

        this.pointerX = x
        this.pointerY = y

        const viewportWidth = window.innerWidth
        const viewportHeight = window.innerHeight
        const rect = this.rootEl.getBoundingClientRect()
        const maxLeft = Math.max(TOOLTIP_VIEWPORT_PADDING, viewportWidth - rect.width - TOOLTIP_VIEWPORT_PADDING)
        const maxTop = Math.max(TOOLTIP_VIEWPORT_PADDING, viewportHeight - rect.height - TOOLTIP_VIEWPORT_PADDING)

        const anchor = this.content?.aboveTrigger && this.triggerEl?.getBoundingClientRect()
        const desiredLeft = anchor ? anchor.left + (anchor.width - rect.width) / 2 : x + TOOLTIP_OFFSET_X
        const desiredTop = anchor ? anchor.top - rect.height - TOOLTIP_OFFSET_Y : y + TOOLTIP_OFFSET_Y
        const left = Math.max(TOOLTIP_VIEWPORT_PADDING, Math.min(desiredLeft, maxLeft))
        const top = Math.max(TOOLTIP_VIEWPORT_PADDING, Math.min(desiredTop, maxTop))

        this.rootEl.style.left = `${left}px`
        this.rootEl.style.top = `${top}px`
    },

    isPinnedFor(ownerKey: string) {
        return this.visible && this.pinned && this.ownerKey === ownerKey
    },

    isVisibleFor(ownerKey: string) {
        return this.visible && this.ownerKey === ownerKey
    },

    showFromEvent(options: EventTooltipOptions) {
        this.show(
            options.content,
            options.event.clientX,
            options.event.clientY,
            {
                pinned: options.pinned === true,
                ownerKey: options.ownerKey,
                triggerEl: options.event.currentTarget as HTMLElement | null,
            }
        )
    },

    moveFromEvent(ownerKey: string, event: MouseEvent) {
        if (!this.isVisibleFor(ownerKey) || this.pinned) {
            return
        }

        this.positionAt(event.clientX, event.clientY)
    },

    hideOwner(ownerKey: string) {
        if (!this.isVisibleFor(ownerKey)) {
            return
        }

        this.hide()
    },

    hideOwnerIfNotPinned(ownerKey: string) {
        if (!this.isVisibleFor(ownerKey) || this.isPinnedFor(ownerKey)) {
            return
        }

        this.hide()
    },

    togglePinnedFromEvent(options: EventTooltipOptions) {
        if (this.isPinnedFor(options.ownerKey)) {
            this.hide()
            return false
        }

        this.showFromEvent({
            ...options,
            pinned: true,
        })
        return true
    },

    renderContent(content: TooltipOverlayContent) {
        if (!this.rootEl || !this.titleEl || !this.descriptionEl || !this.rowsEl) {
            return
        }

        this.rootEl.classList.toggle('variant-positive', content.variant === 'positive')
        this.rootEl.classList.toggle('variant-adverse', content.variant === 'adverse')
        this.rootEl.style.setProperty('--tooltip-class-icon', content.classIcon ? `url("${content.classIcon}")` : null)

        this.titleEl.className = `ui-tooltip-title${content.titleClassName ? ` ${content.titleClassName}` : ''}`
        this.titleEl.textContent = content.title ?? ''
        this.titleEl.style.color = content.titleColor ?? ''
        if (this.actionsEl) this.actionsEl.style.display = content.titleAction ? 'flex' : 'none'
        if (this.titleActionEl) {
            this.titleActionEl.style.display = content.titleAction ? 'inline-flex' : 'none'
            if (content.titleAction) {
                this.titleActionEl.setAttribute('aria-label', content.titleAction.label)
                this.titleActionEl.title = content.titleAction.label
                const icon = this.titleActionEl.firstElementChild as HTMLImageElement
                if (icon.getAttribute('src') !== content.titleAction.icon) icon.src = content.titleAction.icon
            }
        }
        if (this.titleMetaEl) {
            this.titleMetaEl.className = `ui-tooltip-title-meta${content.titleMetaClassName ? ` ${content.titleMetaClassName}` : ''}`
            this.titleMetaEl.textContent = content.titleMeta ?? ''
            this.titleMetaEl.style.display = content.titleMeta ? 'inline' : 'none'
        }

        if (this.topRightEl) {
            if (this.topRightTextEl) {
                this.topRightTextEl.textContent = content.topRightText ?? ''
            }
            if (this.topRightMetaEl) {
                this.topRightMetaEl.textContent = content.topRightMeta ?? ''
                this.topRightMetaEl.style.display = content.topRightMeta ? 'inline' : 'none'
            }
            this.topRightEl.style.display = content.topRightText || content.topRightMeta ? 'flex' : 'none'
        }

        const description = Array.isArray(content.description) ? content.description : content.description?.trim() ?? ''
        if (typeof description === 'string') this.descriptionEl.textContent = description
        else this.descriptionEl.replaceChildren(...description)
        this.descriptionEl.style.display = description.length ? 'block' : 'none'

        this.rowsEl.replaceChildren()
        const rows = Array.isArray(content.rows) ? content.rows : []
        this.rowsEl.style.display = rows.length > 0 ? '' : 'none'

        for (const row of rows) {
            const rowEl = document.createElement('div')
            rowEl.className = `ui-tooltip-row${row.className ? ` ${row.className}` : ''}`

            if (row.icon) rowEl.appendChild(row.icon)
            if (row.label) {
                const labelEl = document.createElement('span')
                labelEl.className = 'ui-tooltip-row-label'
                labelEl.textContent = `${row.label}${row.separator ?? ':'}`
                rowEl.appendChild(labelEl)
            }

            const valueEl = document.createElement('span')
            valueEl.className = 'ui-tooltip-row-value'
            valueEl.textContent = row.value
            rowEl.appendChild(valueEl)

            this.rowsEl.appendChild(rowEl)
        }
    },

    onDocumentPointerDown(event: PointerEvent) {
        if (!TooltipOverlayManager.visible) {
            return
        }

        const target = event.target as Node | null
        if (target && TooltipOverlayManager.rootEl?.contains(target)) {
            return
        }

        if (target && TooltipOverlayManager.triggerEl?.contains(target)) {
            return
        }

        TooltipOverlayManager.hide()
    },

    onDocumentKeyDown(event: KeyboardEvent) {
        if (event.key === 'Escape' && TooltipOverlayManager.visible) {
            event.preventDefault()
            TooltipOverlayManager.hide()
        }
    },
}
