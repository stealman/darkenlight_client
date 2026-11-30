import {CAVERN_DEPTHS, CAVERN_DEPTHS_RGB, CAVERN_FLOOR, CAVERN_VOID} from '@game/world/cavernTerrain'

export const TERRAIN_TYPES = [
    {id: 1, label: 'Dirt', color: [128, 64, 32]},
    {id: 2, label: 'Grass', color: [0, 255, 0]},
    {id: 3, label: 'Mountain', color: [128, 128, 128]},
    {id: 4, label: 'Muddy Dirt', color: [110, 90, 60]},
    {id: 5, label: 'Winter Grass', color: [128, 192, 0]},
    {id: 50, label: 'Water', color: [0, 0, 255]},
    {id: 0, label: 'Empty', color: [0, 0, 0]},
]

export const CAVERN_TERRAIN_TYPES = [
    {id: CAVERN_FLOOR, label: 'Rocky cavern', color: [128, 128, 128]},
    {id: CAVERN_VOID, label: 'WALLS', color: [0, 0, 0]},
    {id: CAVERN_DEPTHS, label: 'DEPTHS', color: CAVERN_DEPTHS_RGB},
]

const allTerrains = [...TERRAIN_TYPES, ...CAVERN_TERRAIN_TYPES]
export const getTerrainColor = (type: number) => allTerrains.find(terrain => terrain.id === type)?.color ?? [128, 64, 32]

function getTerrainByColor(red: number, green: number, blue: number, indoor: boolean) {
    const terrains = indoor ? CAVERN_TERRAIN_TYPES : TERRAIN_TYPES
    return terrains.find(({color}) => color[0] === red && color[1] === green && color[2] === blue) ?? terrains[0]
}

export const getTerrainTypeByColor = (red: number, green: number, blue: number, indoor: boolean) => getTerrainByColor(red, green, blue, indoor).id
export const getTerrainMapPixelValue = (red: number, green: number, blue: number, indoor: boolean) => getTerrainByColor(red, green, blue, indoor).label

export const getConnectedAreaByTerrain = (pixelContext: CanvasRenderingContext2D, width: number, height: number, start: {x: number; z: number}) => {
    const pixels = pixelContext.getImageData(0, 0, width, height).data
    const startIndex = (start.z * width + start.x) * 4
    const targetRed = pixels[startIndex]
    const targetGreen = pixels[startIndex + 1]
    const targetBlue = pixels[startIndex + 2]
    const visited = new Uint8Array(width * height)
    const queue = new Int32Array(width * height)
    const connected = new Set<number>()
    let readIndex = 0
    let writeIndex = 1
    queue[0] = start.z * width + start.x
    visited[queue[0]] = 1
    while (readIndex < writeIndex) {
        const index = queue[readIndex++]
        connected.add(index)
        const x = index % width
        const z = Math.floor(index / width)
        const tryAdd = (neighborIndex: number) => {
            const pixelIndex = neighborIndex * 4
            if (!visited[neighborIndex]
                && pixels[pixelIndex] === targetRed
                && pixels[pixelIndex + 1] === targetGreen
                && pixels[pixelIndex + 2] === targetBlue) {
                visited[neighborIndex] = 1
                queue[writeIndex++] = neighborIndex
            }
        }
        if (x > 0) tryAdd(index - 1)
        if (x < width - 1) tryAdd(index + 1)
        if (z > 0) tryAdd(index - width)
        if (z < height - 1) tryAdd(index + width)
    }
    return connected
}
