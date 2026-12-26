const {randomUUID} = require('node:crypto')
const {MongoClient} = require('../../../server/darkenlight_server/node_modules/mongodb')

// Never use a developer's personal roster from automated browser tests.
module.exports = async function withSaveDatabase(test) {
    const name = 'darkenlight_saves_test_' + randomUUID().replaceAll('-', '')
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017'
    process.env.DARKENLIGHT_SAVE_DB = name
    const client = new MongoClient(process.env.MONGODB_URI, {serverSelectionTimeoutMS: 5000})
    try {
        await client.connect()
        await test(client.db(name).collection('saves'))
    } finally {
        try { await client.db(name).dropDatabase() }
        finally { await client.close() }
    }
}
