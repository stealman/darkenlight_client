

export const stoneWallAttributes = ['precision', 'damage', 'height', 'width'] as const
export type StoneWallAttribute = typeof stoneWallAttributes[number]
export type StoneWallBounds = {
    orientation: 'X' | 'Z' | '–'
    ranges: Record<StoneWallAttribute, {min: number, max: number}>
}

export const stoneWallAttributeValues = {
    precision: Array.from({length: 10}, (_, index) => index + 1),
    damage: Array.from({length: 11}, (_, index) => index),
    height: Array.from({length: 8}, (_, index) => (index + 1) / 4),
    width: Array.from({length: 9}, (_, index) => (index + 2) / 10),
}

export function validStoneWallBounds(bounds: StoneWallBounds) {
    return stoneWallAttributes.every(attribute => {
        const {min, max} = bounds.ranges[attribute]
        const values = stoneWallAttributeValues[attribute]
        return min <= max && values.includes(min) && values.includes(max)
    })
}
