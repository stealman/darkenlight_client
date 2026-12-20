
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

// Equipset - Helmet
export function getEquipSetHelmetSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" fill="#000000" viewBox="0 0 32 32" version="1.1" xmlns="http://www.w3.org/2000/svg">
    <title>helmet</title>
    <path d="M28.268 16.128c1.527-1.641 2.416-3.607 2.416-5.721-0-2.771-1.586-5.278-4.072-7.142 0.881 1.189 1.441 2.524 1.441 3.96 0 1.48-0.527 2.872-1.456 4.085l-0.599-1.726-2.873 0.899c-1.269-1.714-2.943-2.739-5.091-3.112-0.542-2.757-1.316-5.938-1.982-5.938s-1.44 3.181-1.982 5.938c-2.148 0.373-3.822 1.398-5.090 3.112l-2.872-0.899-0.598 1.726c-0.929-1.214-1.456-2.606-1.456-4.086 0-1.436 0.56-2.771 1.441-3.96-2.487 1.865-4.073 4.372-4.073 7.143 0 2.114 0.89 4.080 2.417 5.721l-0.625 1.803 2.877 1.328c-0.308 2.418-0.449 5.214-0.449 8.405 3.221 1.87 6.791 2.8 10.413 2.777 3.622 0.023 7.191-0.907 10.413-2.777 0-3.191-0.141-5.986-0.449-8.404l2.878-1.329-0.626-1.804zM17.44 21.359c-0.307 2.517-0.722 6.365-0.722 8.75h-1.331c0-2.388-0.416-6.241-0.723-8.758-4.542-0.291-6.496-1.882-6.496-1.882s0.144-1.054 0.285-1.881c0-0.001 0-0.003 0.001-0.004 0.011-0.064 0.022-0.126 0.033-0.187 0.001-0.005 0.002-0.009 0.002-0.014 0.004-0.025 0.009-0.049 0.013-0.073 0.001-0.006 0.002-0.011 0.003-0.017 0.010-0.055 0.020-0.109 0.030-0.159 0.001-0.006 0.002-0.013 0.004-0.019 0.004-0.019 0.007-0.038 0.011-0.056 0.001-0.006 0.003-0.013 0.004-0.019 0.005-0.023 0.010-0.046 0.014-0.068 2.401 0.809 4.929 1.216 7.486 1.201 2.556 0.014 5.084-0.393 7.485-1.201 0.005 0.021 0.009 0.044 0.014 0.066 0.002 0.008 0.003 0.016 0.005 0.024 0.003 0.016 0.006 0.032 0.010 0.048 0.002 0.009 0.003 0.018 0.005 0.027 0.004 0.021 0.008 0.042 0.012 0.064 0.002 0.009 0.003 0.018 0.005 0.026 0.004 0.019 0.007 0.039 0.011 0.059 0.002 0.012 0.004 0.023 0.006 0.035 0.003 0.015 0.006 0.031 0.008 0.046 0.002 0.012 0.004 0.025 0.007 0.037 0.003 0.019 0.007 0.038 0.010 0.058s0.007 0.037 0.010 0.056c0.003 0.016 0.006 0.032 0.008 0.049 0.003 0.015 0.005 0.030 0.008 0.045 0.002 0.014 0.005 0.028 0.007 0.042 0.003 0.016 0.005 0.032 0.008 0.049 0.002 0.014 0.005 0.029 0.007 0.043 0.004 0.027 0.009 0.053 0.013 0.080 0.002 0.015 0.005 0.030 0.007 0.044 0.003 0.017 0.005 0.033 0.008 0.050 0.002 0.014 0.005 0.028 0.007 0.042 0.003 0.016 0.005 0.032 0.008 0.047 0.004 0.023 0.007 0.045 0.011 0.068 0.003 0.017 0.006 0.035 0.008 0.052s0.006 0.037 0.009 0.055c0.002 0.014 0.004 0.028 0.006 0.042 0.003 0.017 0.005 0.035 0.008 0.052 0.002 0.013 0.004 0.027 0.006 0.040 0.004 0.028 0.009 0.056 0.013 0.084 0.001 0.009 0.003 0.017 0.004 0.026 0.003 0.023 0.007 0.046 0.010 0.068 0.001 0.008 0.003 0.017 0.004 0.025 0.004 0.026 0.008 0.051 0.011 0.076 0.001 0.004 0.001 0.008 0.002 0.012 0.072 0.481 0.123 0.859 0.123 0.859s-1.886 1.62-6.498 1.889z"></path>
    </svg>
`
}

// Equipset - Necklace
export function getEquipSetNecklaceSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" fill="#000000" width="800px" height="800px" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
<path d="M15.185,1.018a1,1,0,1,0-.37,1.964C18.341,3.647,21,5.805,21,8c0,2.71-4.122,5-9,5S3,10.71,3,8c0-2.2,2.659-4.353,6.185-5.018a1,1,0,1,0-.37-1.964C4.287,1.871,1,4.808,1,8c0,3.049,2.922,5.578,7.116,6.558A.985.985,0,0,0,8,15v6a1,1,0,0,0,.684.948l3,1a.986.986,0,0,0,.632,0l3-1A1,1,0,0,0,16,21V15a.985.985,0,0,0-.116-.442C20.078,13.578,23,11.049,23,8,23,4.808,19.713,1.871,15.185,1.018ZM14,20.279l-2,.667-2-.667V15.721l2-.667,2,.667Z"/>
</svg>
`
}

// Equipset - Arms
export function getEquipSetArmsSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" fill="#000000" width="800px" height="800px" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg">
  <path d="M165 472l10 2q13 2 28 6 20 6 41 15 25 11 50 26 28 19 54 43 30 28 56 63 28 38 51 85 26 52 44 113 3-21-3-60-7-48-25-93-22-57-56-99-42-51-99-76-66-30-151-25zm207-236l8-4q11-6 24-11 18-6 37-9 24-3 49-1 29 2 58 13 33 11 65 33 36 24 70 60 38 40 74 94 29-24 77-47 24-11 42-17l-11-16q-15-19-32-38-24-28-48-53-31-31-62-55-37-29-72-48-41-22-78-31-43-10-81-3-42 8-80 35-40 15-51 40-7 18 1 40 4 11 10 18zm138 596q-1 5-.5-8t4.5-31q4-24 12-50 10-33 25-65 18-38 41-74 27-42 61-79 39-42 85-79 52-41 113-75 5 27-6 51-6 12-12 18l-10 2q-13 4-28 10-20 8-40 19-26 14-49 33-29 22-54 49-29 31-53 69-28 42-49 92-24 55-40 118zM212 505q-57-26-79-6-16 15-10 55 3 27 13 49l9 29q12 36 28 71 24 47 52 85 36 46 79 73 50 32 108 36 72 5 74-47 1-44-49-122-45-69-111-135t-114-88zm160 338l-16-4q-20-7-41-19-28-18-54-44-31-32-56-77-29-53-47-121-2-6 .5-11.5t8.5-7 12 3.5l6 1q6 1 14 3 11 4 24 10 15 8 30 20 19 15 38 34 22 22 43 50 24 32 48 71 26 43 52 95-8 9-24 8-12 0-26-6zm0-596q-17 34-40 86-17 39-26 55-13 23-29 38t-43 28l10-2q13-2 27-2 20 0 40 3 24 3 46 12 27 11 50 28 26 19 47 47 24 31 41 73 19 45 29 103 30-96 84-169 51-68 138-133-59-69-115-111-48-36-96-52-38-12-80-12-24 0-67 6zm265 171l-18 76q2-9 1-18-1-18-12-29-9 10-19 17-5 4-16 9-19 9-30 20t-10 27q0 9 6 27 3 10 4 15 1 7 0 12l-8-11q-10-15-18-36l-7-19q-8-22-10-28-1-9 4.5-11t23.5-4h5q27-2 42-10 27-14 40-52 10-28 2-44-8-14-24.5-15t-28.5 8q-3 3-3.5 1.5t.5-7.5q1-13-1-18-4-9-21-5-25 7 3-8l33-17q32 10 48 31 14 17 17 40 3 16 0 34z"/>
</svg>
`
}

// Equipset - Armor
export function getEquipSetArmorSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" fill="#000000" width="800px" height="800px" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg">
  <path d="M718 468q7 9 15 17 19 23 38 47 18-9 64-3 23 3 42 8l21-21v-4q0-3-3-7t-11.5-6-24.5-1q-19 2-36-2-13-4-24-10l-34-22-39-17zm142 0q1-2 2-5 3-6 8-11 6-8 16-13-22-13-29-29-7-13-10-44-12-34-36-61-20-21-47-37-20-12-41-20l-17-5-6 5q-7 5-16 7-11 3-23-1 19 56 11 90-3 16-11 22 48 22 78 51 21 25 44 39 19 11 39 14 14 2 27 0zM560 313q23-16 37-32 12-13 18-24 4-9 5-16l1-5q-19-15-38-41-21-30-18-45-8 0-28-9.5T505 128q-20-4-38 2-23 8-45 33-2 19-6 35l-2 12 7 10q10 10 24 17 19 8 42 7 28-1 61-17-16 13-44 21-34 9-65 5-38-5-64-30 4 27 4 34l-4-9 4 9q20 33 53 51 54 28 128 5zM437 173l8-4q23-12 41-13 33-3 66 20-36 28-79 15-22-6-36-18zm-61 78l-1-3zm-40 115q-2-3-4-5-5-7-7-17-4-15-2-35 3-24 13-55-16 5-32-3-8-3-13-8l-17 5q-21 8-41 19-27 17-47 38-24 27-36 61-3 31-9 44-8 16-30 29 14 8 21 19 4 6 6 10l10 2q13 2 27 0 20-3 39-14 23-14 44-39 30-29 78-51zM120 537q11-2 21-4 25-5 45-6 27-1 41 5 29-39 53-64l-9-21-39 17-34 22q-11 6-23 9-18 5-37 3-15-1-23.5 1t-11.5 5.5-4 7.5v4zm517 193q7-54 12-84t8-42.5 5.5-15.5 6.5-2.5 7.5-.5 7.5-8q21-29 19-84-1-31-12-81l-3-17q-9-3-25-13-25-18-50-27-43-15-114-19-71 4-114 19-25 9-51 27-15 10-24 13l-3 17q-11 50-12 81-3 55 18 84 5 7 8.5 8t7.5.5 6 2.5 5.5 15.5 8 42.5 12.5 84q19-13 80 1 31 7 58 16l29-9q34-10 60-13 35-5 49 5zm-309-47q2 34-23 83-13 25-26 43l193 49 6-6q8-6 13-13 7-10 8-19 0 13 13 26 7 7 14 12l192-49-13-21q-14-26-23-49-12-33-13-56-6 14-12 63l-4 27q-28-7-71-3-24 3-64 11l-18 3q-2 13-2 19 0-7-1-19l-19-4q-40-7-64-10-43-4-70 3l-4-26q-3-26-5-36-3-18-7-28z"/>
</svg>
`
}

// Equipset - Hand
export function getEquipSetHandSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" fill="#000000" width="800px" height="800px" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg">
  <path d="M448 718l3 1q-1-1-2-1h-1zm19 3l-16-2q4 3 1.5 17t6.5 53q4 20 9 37 9-6 12-9.5t6.5-9T493 797q-14-6-22-19-5-11-6-25-1-11 1-22zm-310-27l-1-1zm194-298q-27 42-39 83-6 21-6 32l-21 45-13-32-18 8-4 54-19-26-15 14 4 13q6 16 18 32 17 24 42 46 32 28 76 52-4 24-6 57l-2 27q-3-1-14-3-31-5-54-15-41-18-77-58-1-8 1.5-13t6.5-8l3-1 19 16q23 18 41 28 25 15 37 11 3-16 8-38l-14-7q-17-8-32-19-22-16-37-34-19-22-28-47l-2 15q-2 27-6 38-6 19-20 24-20 8-23 4l5 19 14 17q18 21 39 39 30 26 62 43 39 21 79 27 48 8 95-4-17-16-20-51-2-29 6-66-17-23-34-68l57 59 34-11-9-18 23-3q27-3 46-4 28-1 37 4 20-10 103-61l20-30q24-37 42-68 25-43 36-69 4-15-1-29-3-8-7-12l-31 16-23 24q-23 26-26 39-3 10-17.5 25T654 538q-21 12-38 13 2-20 31-71 14-26 28-47l75-93 60-62 11-11q13-13 18-27 7-19-3-35-7-3-15-2-6 1-13 3l-5 3-115 88-74 78-36 35-7 1q-7 1-9.5-2.5T566 393q16-25 56-78l62-65 22-7q26-8 44-17 25-11 29-21 6-13 6-26 0-6-2-9l-14-11-36 16q-42 18-70 28-19 8-42 29-16 15-32 35l-13 17-66 77 19-38 55-64 44-53 30-9q32-10 38.5-17t7.5-19q1-6 0-11l-21-9-37 16-51 3-103 63q-14 13-55 61-59 69-86 112z"/>
</svg>
`
}

// Equipset - Ring
export function getEquipSetRingSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" fill="#000000" width="800px" height="800px" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg">
  <path d="M839 244q-39-69-126-75-73-4-189 36-65 23-137 68-36 22-59 40l1 1q-24 25-49 58-50 65-78 125-51 111-53 185-3 87 62 132 52 36 158-11 75-34 170-105 47-36 80-65l29-29q36-36 68-72 45-52 75-98 38-57 51-102 16-54-3-88zM579 589q-20 17-40 33-49 40-94 70-62 41-106 58-55 20-79 0-27-23-10-76 13-41 57-111 28-45 76-94 26-28 47-46h1q21-21 49-42 53-42 100-65 74-37 115-46 55-12 76 17 23 32-27 111-36 56-104 129-34 37-61 62z"/>
</svg>
`
}

// Equipset - Legs
export function getEquipSetLegsSvg(className: string, id: string) {
    return `
<svg class="${className} noselect" id="${id}" fill="#000000" width="800px" height="800px" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg">
  <path d="M498 250l-112 23 12-3q15-4 30-10 21-8 37-19-25-2-76-5l-46-2h158v-81h-33l3-29h30l-3-15-67-5q-75-5-115-11-22-3-34-2-10 0-12.5 2.5T269 99l1 3 25 15v8l-18 8 15 18-25 37-33 8v31l33 22-6 76 13 50q14 61 24 114 11 24 22 42l8 13-21 15 21 20-2 6q-3 8-5 19-2 15-1 33 2 24 8 52 8 45 23 90 6 17 8 25 2 12 2 25 0 23-12 41-6 9-12 13l8 3q10 4 23 6 18 2 38 1 26-2 54-9-13-13-22-35-5-10-7-18l8-59q9-64 17-90 5-19 4-44-1-15-5-38-3-16-2-19 2-4 10-10l8-5-15-26 12-55 5-90q6-91 12-99t6-16q0-3-2-6zm2 0l112 23-12-3q-15-4-30-10-21-8-37-19 40-4 122-7H497v-81h33l-3-29h-30l3-15 67-5q75-5 115-11 22-3 34-2 10 0 12.5 2.5t.5 5.5l-1 3-25 15v8l18 8-15 18 25 37 33 8v31l-33 22 6 76-13 50q-14 61-24 114-18 38-30 55l21 15-21 20 2 6q3 8 5 19 2 15 1 33-2 24-8 52-8 45-23 90-6 17-8 25-2 12-2 25 0 16 6 30 4 10 12 18l6 6-8 3q-10 4-23 6-18 2-38 1-26-2-54-9 10-10 17-23 5-10 9-21l3-9-8-59q-9-64-17-90-5-19-4-44 1-15 5-38 3-16 2-19-3-6-18-15l15-26-12-55-5-90q-6-91-12-99-4-6-5-10.5t0-8.5l1-3zm-17-121h36v17h-36v-17z"/>
</svg>
`
}
