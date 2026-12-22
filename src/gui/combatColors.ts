// Shared by combat overlays and activity history; keep independent of game managers.
export function getDamageColor(hitQuality: 'P' | 'N' | 'G' | null, defaultColor: string): string {
    if (hitQuality === 'P') return '#ffd45c'
    if (hitQuality === 'G') return '#a9a9a9'
    return defaultColor
}

export function getRelationColor(relation: 'ALLY' | 'ENEMY' | 'NEUTRAL'): string {
    return relation === 'ENEMY' ? '#f08f56' : relation === 'ALLY' ? '#56aaff' : '#aaaaaa'
}

// Interpolate RGB channels once per danger update, outside the render loop.
export function getMonsterDangerColor(powerRatio: number): string {
    const equal = getRelationColor('ENEMY')
    if (powerRatio === 1 || !Number.isFinite(powerRatio)) return equal
    const endpoint = powerRatio < 1 ? '#ffe04c' : '#dc2032'
    const amount = powerRatio < 1 ? (1 - powerRatio) / 0.8 : (powerRatio - 1) / 2
    if (amount >= 1) return endpoint
    let color = '#'
    for (let i = 1; i < 7; i += 2) {
        const from = parseInt(equal.slice(i, i + 2), 16)
        const to = parseInt(endpoint.slice(i, i + 2), 16)
        color += Math.round(from + (to - from) * amount).toString(16).padStart(2, '0')
    }
    return color
}
