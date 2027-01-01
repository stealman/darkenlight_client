const {writeFileSync} = require('node:fs')
const {join} = require('node:path')
const {encode} = require('fast-png')
const palette = require('../src/babylon/character/hairPalette.json')

const data = Uint8Array.from(palette.flatMap(({color}) => [...Buffer.from(color.slice(1), 'hex')]))
writeFileSync(join(__dirname, '../public/models/human/hair_palette.png'), encode({width: 4, height: 4, channels: 3, data}))
