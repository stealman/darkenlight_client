const assert = require('node:assert/strict')
const {test} = require('node:test')
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const read = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8')
function evaluate(source, dependencies = {}, document = {}) {
    const exports = {}
    const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText
    new Function('exports', 'require', 'document', code)(exports, name => dependencies[name] || {}, document)
    return exports
}

function fixture() {
    // Exercise the real lookup and footprint-distance methods without initializing the world renderer.
    const source = read('babylon/world/statics/staticsManager.ts')
    const ast = ts.createSourceFile('statics.ts', source, ts.ScriptTarget.ES2020, true)
    const methods = []
    function visit(node) {
        if (ts.isMethodDeclaration(node) && ['getClosestStaticInDistance', 'getDistanceToStaticFootprint'].includes(node.name.getText(ast))) methods.push(node.getText(ast))
        ts.forEachChild(node, visit)
    }
    visit(ast)
    const {lookup: statics} = evaluate('export const lookup = {' + methods.join(',') + '}')
    statics.closestContainer = () => null
    const makeSign = x => ({position: {x, z: 0}, getSize: () => 1})
    const near = makeSign(1), edge = makeSign(2)
    statics.staticsByType = new Map([[404, new Set([edge, near])]])
    const player = {isDead: {value: false}, nearFireplace: null, myChar: {id: 1, className: 'Warrior', pos: {x: 0, z: 0}, getBoxSize: () => 1}}
    const ground = {nearbyItem: null, canPickUpItem: () => true}
    let clicks = 0
    const opened = []
    const audio = {playGuiButtonClick: () => clicks++}
    const targeting = {selectedTarget: null}
    const monsters = new Map()
    const used = []
    const document = {createElement: () => ({
        style: {}, attributes: {}, classList: {add() {}}, append() {},
        setAttribute(name, value) {this.attributes[name] = value},
    })}
    const dependencies = {
        '@/data/myPlayer': {MyPlayer: player},
        '@/data/items/item': {WeaponCategories: {BOW: 'BOW'}},
        '@/data/storyManager': {StoryManager: {interactionBlocked: {value: false}, mineNestTargets: []}},
        '@game/game/mechanics/gathering': {WOOD_BY_TREE_LEVEL: []},
        '@/babylon/world/statics/questObjectHighlight': {showQuestObjectHighlight() {}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: statics},
        '@/babylon/world/groundItemsManager': {GroundItemsManager: ground},
        '@/data/worldDataManager': {WorldDataManager: {getCoveredBlocks: () => [], worldDataMap: new Map()}},
        '@/babylon/world/treeManager': {TreeManager: {isAnyTreeInDistance: () => false, getWoodcuttingTarget: () => null}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {getClosestDoorIdInDistance: () => null}},
        '@/gui/targettingManager': {TargetingManager: targeting},
        '@/data/partyManager': {PartyManager: {state: {value: null}, invite: id => used.push(id)}},
        '@/data/npcInteractionManager': {NpcInteractionManager: {useNpc: id => used.push(id)}},
        '@/data/inventoryManager': {InventoryManager: {pickItem: () => used.push(ground.nearbyItem.id)}},
        '@/babylon/monsters/monsterManager': {MonsterManager: {monsters}},
        '@/babylon/monsters/codebook/monsterCodebook': {MonsterTypes: {SHEEP: 'sheep'}},
        '@babylonjs/core': {Vector3: {DistanceSquared: (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2}},
        '@/network/messages': {ShearSheepMsg: class {constructor(id) {this.id = id}}},
        '@/network/connector': {Connector: {sendMessage: msg => used.push(msg.id)}},
        '@/babylon/audio/audioManager': {AudioManager: audio},
        '@/gui/signpostReader': {SignpostReader: {open(sign) {opened.push(sign); audio.playGuiButtonClick()}}},
        '@/i18n': {t: key => key},
    }
    const {NpcManager} = dependencies['@/babylon/npc/npcManager'] = evaluate(read('babylon/npc/npcManager.ts'), dependencies)
    const {GuiButtonsManager: gui, GuiOpportunityActions: actions} = evaluate(read('gui/guiButtonsManager.ts'), dependencies, document)
    gui.createOpportunityButtons()
    const refresh = () => {gui.nextOpportunityUpdateAt = 0; gui.onFrame(1000)}
    return {gui, actions, player, ground, targeting, monsters, npcs: NpcManager.npcs, used, near, edge, statics, opened, refresh,
        get clicks() {return clicks}}
}

test('waiting requires permission at the nearby fire and keeps rest as the default opportunity', () => {
    const {gui, actions, player, refresh} = fixture()
    const button = gui.opportunityButtons.get(actions.WAIT.name)
    player.campfireWait = {value: null}
    player.worldId = 1
    player.stopMove = () => {}
    player.myChar.getWeapon = () => null
    player.nearFireplace = {x: 0, z: 0, allowWaiting: false}
    refresh()
    assert.equal(button.visible, false)
    player.nearFireplace.allowWaiting = true
    refresh()
    assert.equal(button.visible, true)
    assert.equal(gui.primaryOpportunityButton.action, actions.RESTING)
    gui.onclickOpportunityButton(actions.WAIT.name)
    assert.deepEqual(player.campfireWait.value, {worldId: 1, x: 0, z: 0})
    player.campfireWait.value = null
    player.nearFireplace = null
    gui.onclickOpportunityButton(actions.WAIT.name)
    assert.equal(player.campfireWait.value, null)
})

test('a selected NPC without tabs has no interaction button and cannot open a dialog', () => {
    const {gui, actions, targeting, npcs, refresh, used, statics} = fixture()
    statics.staticsByType.clear()
    const npc = {id: 7, pos: {x: 1, z: 0}, canInteract: false, getObjectType: () => 'N', getDistanceFromMyPlayer: () => 1}
    npcs.set(npc.id, npc)
    targeting.selectedTarget = npc
    const button = gui.opportunityButtons.get(actions.NPC_USE.name)
    refresh()
    assert.equal(button.visible, false)
    assert.equal(gui.clickFirstAvailableOpportunityButton(), false)
    gui.clickOnNpcUseButton()
    assert.deepEqual(used, [])
    npc.canInteract = true
    refresh()
    assert.equal(button.visible, true)
    assert.equal(gui.clickFirstAvailableOpportunityButton(), true)
    assert.deepEqual(used, [npc.id])
    npc.canInteract = false
    gui.clickOnNpcUseButton()
    assert.deepEqual(used, [npc.id])
    refresh()
    assert.equal(button.visible, false)
})

test('selected opportunities win over a closer sign and closer targets of the same kind, including on Space', () => {
    const {gui, actions, ground, targeting, monsters, npcs, used, near, refresh} = fixture()
    near.position.x = .1
    const npc = (id, x) => ({id, pos: {x, z: 0}, canInteract: true, getObjectType: () => 'N',
        getDistanceFromMyPlayer() {return this.pos.x}})
    npcs.set(1, npc(1, .5))
    npcs.set(2, npc(2, 3))
    const sheep = (id, x) => ({id, pos: {x, z: 0}, mobType: 'sheep', hpPercent: 100, getObjectType: () => 'M'})
    monsters.set(3, sheep(3, .4))
    monsters.set(4, sheep(4, 2))
    const check = (action, id) => {
        refresh()
        assert.equal(gui.primaryOpportunityButton.action, action)
        assert.equal(gui.primaryOpportunityButton.htmlEl.attributes['data-primary'], 'true')
        assert.equal(gui.clickFirstAvailableOpportunityButton(), true)
        assert.deepEqual(used.splice(0), [id])
    }
    targeting.selectedTarget = npcs.get(2)
    check(actions.NPC_USE, 2)
    targeting.selectedTarget.pos.x = 3.01
    refresh()
    assert.equal(gui.primaryOpportunityButton.action, actions.READ_SIGNPOST)
    targeting.selectedTarget = monsters.get(4)
    check(actions.SHEAR_SHEEP, 4)
    targeting.selectedTarget.woolReadyAt = Infinity
    refresh()
    assert.equal(gui.primaryOpportunityButton.action, actions.READ_SIGNPOST)
    targeting.selectedTarget = {id: 5, getObjectType: () => 'C', pos: {x: 12, z: 0}}
    check(actions.PARTY_INVITE, 5)
    targeting.selectedTarget = null
    ground.selectedItem = ground.nearbyItem = {id: 6, pos: {x: .9, z: 0}}
    check(actions.PICKUP_ITEM, 6)
    ground.selectedItem = null
    refresh()
    assert.equal(gui.primaryOpportunityButton.action, actions.READ_SIGNPOST)
})

test('read-signpost opportunity uses the nearest sign within two tiles and rechecks range on activation', () => {
    const state = fixture()
    const {gui, actions, player, ground, near, edge, statics, opened, refresh} = state
    const button = gui.opportunityButtons.get(actions.READ_SIGNPOST.name)
    assert.match(button.htmlEl.innerHTML, /btn_lupa\.png"/)
    assert.equal(button.htmlEl.attributes['aria-label'], 'signpost.read')
    assert.equal(button.caption.textContent, 'opportunities.read')
    refresh()
    assert.equal(button.visible, true)
    assert.equal(gui.primaryOpportunityButton, button)
    assert.equal(gui.getOpportunityDistanceSquared(actions.READ_SIGNPOST.name), 1)
    gui.onclickOpportunityButton(actions.READ_SIGNPOST.name)
    assert.equal(opened[0], near)
    assert.equal(state.clicks, 1, 'reader and opportunity dispatcher must not double-play the sound')
    assert.equal(gui.clickFirstAvailableOpportunityButton(), true)
    assert.equal(opened[1], near, 'normal opportunity hotkey opens the same reader')
    assert.equal(state.clicks, 2)
    statics.staticsByType.get(404).delete(near)
    refresh()
    assert.equal(button.visible, true, 'two tiles is inclusive')
    assert.equal(gui.getOpportunityDistanceSquared(actions.READ_SIGNPOST.name), 4)
    edge.position.x = 2.001
    gui.onclickOpportunityButton(actions.READ_SIGNPOST.name)
    assert.equal(opened.length, 2, 'stale visible button cannot open a sign outside range')
    assert.equal(state.clicks, 2)
    refresh()
    assert.equal(button.visible, false)
    assert.equal(gui.primaryOpportunityButton, null)
    edge.position.x = 2
    ground.nearbyItem = {pos: {x: .5, z: 0}}
    refresh()
    assert.equal(button.visible, true)
    assert.equal(gui.primaryOpportunityButton.action.name, actions.PICKUP_ITEM.name, 'closer opportunities keep priority')
    player.isDead.value = true
    refresh()
    assert.equal(button.visible, false)
    gui.onclickOpportunityButton(actions.READ_SIGNPOST.name)
    assert.equal(opened.length, 2)
})
