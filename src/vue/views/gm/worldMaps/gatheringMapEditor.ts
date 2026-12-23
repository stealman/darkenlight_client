import {depositsByGray} from '@game/world/oreDeposits'

export const getGatheringMapPixelValue = (red: number) => depositsByGray.get(red)?.name ?? (red ? `Value ${red}` : 'None')
