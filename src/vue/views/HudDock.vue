<template>
    <div id="hud-dock">
        <svg class="hud-frame-defs" width="0" height="0" aria-hidden="true">
            <defs>
                <linearGradient id="hud-metal" x2=".22" y2="1">
                    <stop stop-color="var(--hud-shadow)" />
                    <stop offset=".12" stop-color="var(--hud-light)" />
                    <stop offset=".23" stop-color="var(--hud-mid)" />
                    <stop offset=".39" stop-color="var(--hud-shadow)" />
                    <stop offset=".55" stop-color="var(--hud-light)" />
                    <stop offset=".72" stop-color="var(--hud-mid)" />
                    <stop offset=".85" stop-color="var(--hud-shadow)" />
                    <stop offset="1" stop-color="var(--hud-light)" />
                </linearGradient>
                <linearGradient id="hud-bronze" x2=".9" y2=".6">
                    <stop stop-color="var(--hud-shadow)" />
                    <stop offset=".125" stop-color="var(--hud-light)" />
                    <stop offset=".25" stop-color="var(--hud-mid)" />
                    <stop offset=".375" stop-color="var(--hud-light)" />
                    <stop offset=".5" stop-color="var(--hud-shadow)" />
                    <stop offset=".625" stop-color="var(--hud-mid)" />
                    <stop offset=".75" stop-color="var(--hud-shadow)" />
                    <stop offset=".875" stop-color="var(--hud-light)" />
                    <stop offset="1" stop-color="var(--hud-shadow)" />
                </linearGradient>
                <path id="hud-vessel" pathLength="56" d="M0 38 H-53.03 A20 20 0 0 1 -71.97 24.43 A76 76 0 1 1 71.97 24.43 A20 20 0 0 1 53.03 38 Z" />
                <g id="hud-jewel-setting" fill="url(#hud-metal)" stroke="#26160c">
                    <path d="M-23 -82 Q-6 -86 0 -95 Q6 -86 23 -82 L0 -76Z" />
                    <path d="M0 -91 L5 -84 L0 -74 L-5 -84Z" fill="#211915" stroke="var(--hud-light)" />
                    <path d="M-23 -78 Q-7 -74 0 -65 Q7 -74 23 -78 M-32 -74 L-21 -69 L-13 -73 M32 -74 L21 -69 L13 -73" />
                </g>
                <g id="hud-jewel" fill="var(--low)">
                    <path d="M0 -90 L4.5 -84 L0 -75 L-4.5 -84Z" />
                    <path d="M0 -90 L0 -83 L-4 -84Z M0 -75 L0 -83 L4 -84Z" fill="var(--high)" stroke="none" />
                    <path d="M0 -89 L4 -84 L0 -83Z M0 -76 L-4 -84 L0 -83Z" fill="var(--tone)" stroke="none" />
                </g>
                <g id="hud-rim" fill="none">
                    <use href="#hud-vessel" stroke-width="12" stroke="#190e09" />
                    <use href="#hud-vessel" stroke-width="10" stroke="url(#hud-bronze)" />
                    <use href="#hud-vessel" stroke-width="8" stroke="#342014" />
                    <use href="#hud-vessel" stroke-width="6.7" stroke="var(--hud-light)" />
                    <use href="#hud-vessel" stroke-width="5.3" stroke="url(#hud-bronze)" />
                    <use href="#hud-vessel" stroke-width="3.3" stroke="#56351e" />
                    <use href="#hud-vessel" stroke-width="2" stroke="url(#hud-metal)" />
                    <use href="#hud-vessel" stroke="#341f13" stroke-width="4" stroke-dasharray=".1 .9" />
                    <g v-for="side in [-1, 1]" :key="side" :transform="`scale(${side} 1)`" stroke="#392113" stroke-width=".65" stroke-linejoin="round" fill="url(#hud-metal)">
                        <path d="M14 39 Q35 33 54 39 Q39 38 33 41 L34 39 L25 41 L27 39Z" />
                        <path d="M46 35 Q67 38 71 15 Q72 26 65 34 Q60 39 53 39 L59 36Z" />
                        <path d="M50 35 L60 31 L67 25 L64 32 L56 35Z" />
                    </g>
                </g>
            </defs>
        </svg>
        <div v-for="resource in ['hp', 'mp', 'st']" :key="resource" :id="'hud-' + resource" class="hud-resource">
            <div class="hud-glass">
                <div class="hud-liquid">
                    <span class="hud-current" aria-hidden="true"><canvas width="140" height="108"></canvas></span>
                </div>
            </div>
            <svg viewBox="-92 -92 184 136" aria-hidden="true">
                <use href="#hud-rim" />
                <g v-for="{angle, threshold} in jewels" :key="angle" :transform="angle === 180
                    ? 'translate(0 38) rotate(180) scale(.68 .42) translate(0 82)'
                    : `rotate(${angle}) translate(0 -81.5) scale(.71 .64) translate(0 82)`">
                    <use href="#hud-jewel-setting" />
                    <use href="#hud-jewel" class="hud-facets" :style="{'--threshold': threshold}" />
                </g>
            </svg>
        </div>
        <div id="action-buttons-1"></div>
    </div>
</template>

<script setup lang="ts">
const jewels = [
    {angle: 0, threshold: '90%'},
    {angle: -45, threshold: '75%'}, {angle: 45, threshold: '75%'},
    {angle: -90, threshold: '25%'}, {angle: 90, threshold: '25%'},
    {angle: 180, threshold: '0%'},
]
</script>
