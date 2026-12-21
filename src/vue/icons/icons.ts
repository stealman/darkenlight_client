
// FULLSCREEN SVG
export function getFullScreenSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" preserveAspectRatio="none" version="1.1" viewBox="0 0 512 512">
            <g>
                <g>
                    <path d="M0,0v512h512V0H0z M477.867,477.867H34.133V34.133h443.733V477.867z"/>
                </g>
            </g>
            <g>
                <g>
                    <polygon points="126.533,102.4 199.111,102.4 199.111,68.267 68.267,68.267 68.267,199.111 102.4,199.111 102.4,126.538
\t\t\t198.422,222.558 222.556,198.423 \t\t"/>
                </g>
            </g>
            <g>
                <g>
                    <polygon points="222.557,313.581 198.422,289.445 102.4,385.467 102.4,312.889 68.267,312.889 68.267,443.733 199.111,443.733
\t\t\t199.111,409.6 126.538,409.6 \t\t"/>
                </g>
            </g>
            <g>
                <g>
                    <polygon points="409.6,312.889 409.6,385.467 313.578,289.444 289.444,313.578 385.462,409.6 312.889,409.6 312.889,443.733
\t\t\t443.733,443.733 443.733,312.889 \t\t"/>
                </g>
            </g>
            <g>
                <g>
                    <polygon points="312.889,68.267 312.889,102.4 385.467,102.4 289.444,198.423 313.578,222.558 409.6,126.538 409.6,199.111
\t\t\t443.733,199.111 443.733,68.267 \t\t"/>
                </g>
            </g>
        </svg>
`
}

// RESTORE DEFAULTS SVG
export function getRestoreDefaultsSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
    <path d="M12 4a8 8 0 1 0 7.75 10h-2.1A6 6 0 1 1 12 6c1.51 0 2.9.56 3.96 1.49L13 10.45h7V3.5l-2.62 2.62A9.91 9.91 0 0 0 12 4Z"/>
</svg>
`
}

function hudMetalSvg(className: string, id: string, size: number, shape: string) {
    return `<svg class="${className} noselect" id="${id}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" aria-hidden="true">
        <defs>
            <linearGradient id="${id}-metal" x2=".42" y2="1">
                <stop stop-color="var(--icon-glint, rgb(var(--ui-base)))"/>
                <stop offset=".35" stop-color="var(--icon-metal, rgb(var(--gui-gold)))"/>
                <stop offset="1" stop-color="var(--icon-shade, rgb(var(--ui-darker)))"/>
            </linearGradient>
        </defs>
        ${shape}
    </svg>`
}

function hudEquipmentSvg(id: string, shape: string) {
    return hudMetalSvg('', id, 64, `
        <defs>
            <linearGradient id="${id}-polish" x2=".9" y2=".55">
                <stop stop-color="var(--hud-mid)"/>
                <stop offset=".36" stop-color="var(--icon-glint)"/>
                <stop offset=".65" stop-color="var(--icon-metal)"/>
                <stop offset="1" stop-color="var(--icon-shade)"/>
            </linearGradient>
            <radialGradient id="${id}-dome" cx=".28" cy=".2" r=".83">
                <stop stop-color="var(--icon-glint)"/>
                <stop offset=".45" stop-color="var(--icon-metal)"/>
                <stop offset="1" stop-color="var(--icon-shade)"/>
            </radialGradient>
        </defs>
        <g fill="url(#${id}-metal)" stroke="var(--icon-ink)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            ${shape}
        </g>`)
}

export function getHudBackpackSvg(id: string) {
    return hudEquipmentSvg(id, `
        <path fill="url(#${id}-polish)" d="M5 8L10 3 17 12 23 6 27 10 20 17 35 33 26 40 13 23 6 29 3 25 12 17Z"/>
        <path d="M4 9L2 5 6 1 11 3 12 7 8 11Z"/>
        <path fill="var(--hud-mid)" d="M15 27L30 15 48 13Q56 24 57 42L47 54 20 59 6 49Z"/>
        <g transform="rotate(19 47 21)">
            <path fill="url(#${id}-polish)" d="M41 6H54V37H41Z"/>
            <ellipse fill="url(#${id}-polish)" cx="47.5" cy="6" rx="6.5" ry="3.3"/>
            <path fill="none" d="M42 13H53M42 17H53"/>
        </g>
        <path d="M7 31Q9 17 29 16Q48 11 49 31L55 52Q41 63 17 60L8 56Z"/>
        <path fill="var(--hud-mid)" d="M4 37L15 39 19 56 6 52Z"/>
        <path fill="url(#${id}-polish)" d="M3 34L14 37 16 43 3 41Z"/>
        <path fill="url(#${id}-dome)" d="M8 28Q13 16 28 14Q45 11 49 21L52 29 34 41 14 36Z"/>
        <path fill="var(--icon-ink)" stroke="none" d="M16 42L27 45 21 47ZM41 41L52 34 50 40Z"/>
        <path fill="url(#${id}-polish)" d="M25 24L33 22 39 50 35 56 30 52Z"/>
        <rect x="25" y="33" width="15" height="11" rx="2" transform="rotate(-11 32 38)"/>
        <path fill="none" d="M30 39L35 38"/>
        <path fill="none" stroke="var(--icon-glint)" stroke-width="1.25" opacity=".8" d="M15 26Q19 19 29 18M19 49L21 56 27 56M36 21L44 20"/>`)
}

export function getHudHelmetSvg(id: string) {
    return hudEquipmentSvg(id, `
        <path fill="url(#${id}-dome)" d="M7 29Q6 10 26 6L32 2 38 6Q58 10 57 29L54 33 55 49 37 62 39 39 47 32 35 36 32 47 29 36 17 32 25 39 27 62 9 49 10 33Z"/>
        <path fill="var(--icon-ink)" stroke="none" d="M8 26L26 30 32 35 38 30 56 26 55 31 39 36 32 45 25 36 9 31Z"/>
        <path fill="url(#${id}-polish)" stroke-width="1.35" d="M8 23L24 26 32 31 40 26 56 23 57 28 37 34 32 49 27 34 7 28Z"/>
        <path stroke="none" d="M26 8L32 5 38 8 32 27Z"/>
        <path fill="var(--hud-mid)" stroke="none" d="M32 6L38 8 32 27Z"/>
        <path stroke-width="1.35" d="M10 31L24 39 27 62 9 49ZM54 31L40 39 37 62 55 49Z"/>
        <path fill="none" stroke="var(--icon-glint)" stroke-width="1.25" opacity=".8" d="M13 21Q16 12 25 10M13 36L12 48 23 56M42 40L40 56"/>
        <path fill="var(--hud-mid)" stroke="none" d="M18 42L23 47 24 55ZM49 42L53 36 52 48 42 56Z"/>`)
}

export function getHudJournalSvg(id: string) {
    return hudEquipmentSvg(id, `
        <g transform="rotate(10 32 32)">
            <path fill="var(--hud-mid)" d="M7 14Q7 6 16 6H54V58H15Q7 58 7 50Z"/>
            <path fill="url(#${id}-polish)" d="M15 46H53V55H15Q7 51 15 46Z"/>
            <path fill="url(#${id}-dome)" d="M7 13Q7 5 16 5H55V46H15Q9 46 7 51Z"/>
            <path fill="none" d="M17 6V46M8 15H16M8 36H16"/>
            <path fill="var(--icon-ink)" stroke="none" d="M36 10L40 21 50 25 40 29 36 41 32 29 22 25 32 21Z"/>
            <path fill="var(--icon-glint)" stroke="none" d="M36 19L39 25 36 31 33 25Z"/>
            <path fill="url(#${id}-metal)" d="M36 49H46V62L41 58 36 62Z"/>
            <path fill="none" stroke="var(--icon-glint)" stroke-width="1.5" d="M21 19V9H32M51 31V42H41"/>
        </g>`)
}

export function getSettingsSvg(className: string, id: string) {
    const teeth = Array.from({ length: 32 }, (_, index) => {
        const angle = index * Math.PI / 16 - Math.PI / 2
        const radius = index % 4 === 1 || index % 4 === 2 ? 21 : 16.5
        return `${(24 + Math.cos(angle) * radius).toFixed(2)},${(24 + Math.sin(angle) * radius).toFixed(2)}`
    }).join(' ')
    return hudMetalSvg(className, id, 48, `
        <polygon points="${teeth}" transform="translate(0 1.5)" fill="var(--icon-ink, rgb(var(--ui-darkest)))" stroke="var(--icon-ink, rgb(var(--ui-darkest)))" stroke-width="2" stroke-linejoin="round"/>
        <polygon points="${teeth}" fill="url(#${id}-metal)" stroke="var(--icon-shade, rgb(var(--ui-darker)))" stroke-width="1" stroke-linejoin="round"/>
        <circle cx="24" cy="24" r="10" fill="var(--icon-ink, rgb(var(--ui-darkest)))" stroke="var(--icon-glint, rgb(var(--ui-base)))" stroke-opacity=".65"/>
        <circle cx="24" cy="24" r="6.5" fill="none" stroke="var(--icon-metal, rgb(var(--gui-gold)))" stroke-opacity=".45" stroke-width="2"/>
    `)
}

// INSPECT SVG
export function getInspectSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" viewBox="0 0 24 24" version="1.1" xmlns="http://www.w3.org/2000/svg" >
    <g id="🔍-System-Icons" stroke="none" stroke-width="1" >
        <g id="ic_fluent_inspect_24_regular">
            <path d="M11.1950893,10.1463676 L11.2803,10.2197 L18.7803,17.7197 C19.015,17.9544 19.0675,18.3154 18.9095,18.6073 C18.7689667,18.8666778 18.491742,19.0165444 18.203754,18.9986064 L18.0955,18.9839 L13.8348,18.0869 L11.368,21.6749 C11.1819,21.9456 10.8413,22.0637 10.5275,21.9663 C10.2486556,21.8796333 10.0487444,21.6406309 10.0077623,21.3578731 L10,21.25 L10,10.75 C10,10.4467 10.1827,10.1732 10.463,10.0571 C10.708175,9.95553875 10.9858125,9.99197375 11.1950893,10.1463676 Z M11.5,12.5607 L11.5,18.8353 L12.882,16.8251 C13.0320625,16.6067875 13.2841063,16.4861688 13.5432703,16.5012283 L13.6545,16.5161 L15.9357,16.9964 L11.5,12.5607 Z M19.5,4 C20.8807,4 22,5.11929 22,6.5 L22,15.5 C22,16.7183 21.1285,17.7331 19.975,17.9549 C19.9,17.5176 19.6598,17.1137 19.2849,16.8388 L18.9461,16.5 L19.5,16.5 C20.0523,16.5 20.5,16.0523 20.5,15.5 L20.5,6.5 C20.5,5.94772 20.0523,5.5 19.5,5.5 L4.5,5.5 C3.94772,5.5 3.5,5.94772 3.5,6.5 L3.5,15.5 C3.5,16.0523 3.94772,16.5 4.5,16.5 L9,16.5 L9,18 L4.5,18 C3.11929,18 2,16.8807 2,15.5 L2,6.5 C2,5.11929 3.11929,4 4.5,4 L19.5,4 Z" id="🎨-Color">

</path>
        </g>
    </g>
</svg>
`
}

// LOCK TARGET SVG
export function getTargetLockSvg(className: string, id: string) {
    return `
<span class="${className} noselect" id="${id}" aria-hidden="true">
    <span class="touch-target-face"></span>
    <span class="touch-target-tick touch-target-tick--north"></span>
    <span class="touch-target-tick touch-target-tick--east"></span>
    <span class="touch-target-tick touch-target-tick--south"></span>
    <span class="touch-target-tick touch-target-tick--west"></span>
</span>
`
}

// STOP ACTION SVG
export function getStopActionSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"  xml:space="preserve">
<g>
<path d="M 24.959 68.04 c -0.768 0 -1.536 -0.293 -2.121 -0.879 c -1.172 -1.171 -1.172 -3.071 0 -4.242 l 40.081 -40.081 c 1.172 -1.172 3.07 -1.172 4.242 0 c 1.172 1.171 1.172 3.071 0 4.242 L 27.081 67.161 C 26.495 67.747 25.727 68.04 24.959 68.04 z" style="stroke: none; stroke-width: 1; stroke-dasharray: none; stroke-linecap: butt; stroke-linejoin: miter; stroke-miterlimit: 10; fill: rgb(236,0,0); fill-rule: nonzero; opacity: 1;" transform=" matrix(1 0 0 1 0 0) " stroke-linecap="round"/>
<path d="M 65.04 68.04 c -0.768 0 -1.535 -0.293 -2.121 -0.879 L 22.838 27.081 c -1.172 -1.171 -1.172 -3.071 0 -4.242 c 1.171 -1.172 3.071 -1.172 4.242 0 l 40.081 40.081 c 1.172 1.171 1.172 3.071 0 4.242 C 66.575 67.747 65.808 68.04 65.04 68.04 z" style="stroke: none; stroke-width: 1; stroke-dasharray: none; stroke-linecap: butt; stroke-linejoin: miter; stroke-miterlimit: 10; fill: rgb(236,0,0); fill-rule: nonzero; opacity: 1;" transform=" matrix(1 0 0 1 0 0) " stroke-linecap="round"/>
<path d="M 45 90 C 20.187 90 0 69.813 0 45 C 0 20.187 20.187 0 45 0 c 24.813 0 45 20.187 45 45 C 90 69.813 69.813 90 45 90 z M 45 6 C 23.495 6 6 23.495 6 45 s 17.495 39 39 39 s 39 -17.495 39 -39 S 66.505 6 45 6 z" style="stroke: none; stroke-width: 1; stroke-dasharray: none; stroke-linecap: butt; stroke-linejoin: miter; stroke-miterlimit: 10; fill: rgb(236,0,0); fill-rule: nonzero; opacity: 1;" transform=" matrix(1 0 0 1 0 0) " stroke-linecap="round"/>
   
</g>
</svg>
`
}
