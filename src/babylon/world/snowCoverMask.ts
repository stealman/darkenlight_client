type SnowCoverEntrance = {
    position: {x: number, z: number}
    getSizeX(): number
    getSizeZ(): number
}

const addStoneEntranceMask = (mask: Set<number>, entrance: SnowCoverEntrance, mapSize: number) => {
    const sourceX = Math.floor(entrance.position.x)
    const sourceZ = Math.floor(entrance.position.z)
    const sizeX = entrance.getSizeX()
    const sizeZ = entrance.getSizeZ()
    const runsAlongX = sizeX > sizeZ
    const width = runsAlongX ? sizeX : sizeZ
    const depth = runsAlongX ? sizeZ : sizeX

    for (let depthOffset = 0; depthOffset < depth; depthOffset++) {
        for (const widthOffset of [0, width - 1]) {
            const x = sourceX + (runsAlongX ? widthOffset : depthOffset)
            const z = sourceZ + (runsAlongX ? depthOffset : widthOffset)
            if (x >= 0 && z >= 0 && x < mapSize && z < mapSize) {
                mask.add(x * mapSize + z)
            }
        }
    }
}

export function sameSnowMask(previous: ReadonlySet<number>, next: ReadonlySet<number>) {
    if (previous === next) return true
    if (previous.size !== next.size) return false
    for (const tile of next) if (!previous.has(tile)) return false
    return true
}

export const createEntranceSnowCoverMask = (entrances: Iterable<SnowCoverEntrance>, mapSize: number) => {
    const mask = new Set<number>()
    for (const entrance of entrances) addStoneEntranceMask(mask, entrance, mapSize)
    return mask
}
