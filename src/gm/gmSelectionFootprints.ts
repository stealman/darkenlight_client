import { isPrimitiveDwelling, primitiveDwellings } from '@game/world/buildings/primitiveDwelling'

export const rectangularFootprint = (sizeX: number, sizeZ: number) => {
    const offsets: Array<{x: number, z: number}> = []
    for (let x = 0; x < sizeX; x++) {
        for (let z = 0; z < sizeZ; z++) offsets.push({x, z})
    }
    return offsets
}

export const buildingFootprint = (type: number, facing: string, width: number, depth: number) => {
    if (type === 2) return rectangularFootprint(Math.max(2, width), Math.max(2, depth))
    if (isPrimitiveDwelling(type)) {
        const {width: span, depth: run} = primitiveDwellings[type]
        const sideways = facing === '+X' || facing === '-X'
        return rectangularFootprint(sideways ? run : span, sideways ? span : run)
    }
    if (type === 3) return rectangularFootprint(4, 4)
    if (type === 4) return rectangularFootprint(facing === '+X' || facing === '-X' ? 3 : 4,
        facing === '+X' || facing === '-X' ? 4 : 3)
    const houseWidth = facing === '+X' || facing === '-X' ? 3 : 5
    const houseDepth = facing === '+X' || facing === '-X' ? 5 : 3
    const offsets = rectangularFootprint(houseWidth, houseDepth)
    for (const localX of [1, 2, 3]) {
        if (facing === '+X') offsets.push({x: 3, z: 4 - localX})
        else if (facing === '-Z') offsets.push({x: 4 - localX, z: -1})
        else if (facing === '-X') offsets.push({x: -1, z: localX})
        else offsets.push({x: localX, z: 3})
    }
    return offsets
}
