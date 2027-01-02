const assert = require('node:assert/strict')
const {test} = require('node:test')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const ts = require('typescript')

function loadModule(path, dependencies) {
    const exports = {}
    new Function('exports', 'require', ts.transpileModule(readFileSync(join(__dirname, '../src', path), 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText)(exports, name => dependencies[name] || {})
    return exports
}

test('monster move/stop packets pass through dispatch and guard forwarding without copies', async () => {
    let movePacket, stopPacket
    const NpcManager = {guards: new Map([[7, {}]]), guardMove(data) {movePacket = data}, guardMoveStop(data) {stopPacket = data}}
    const {MonsterManager} = loadModule('babylon/monsters/monsterManager.ts', {'@/babylon/npc/npcManager': {NpcManager}})
    const {MessageProcessor} = loadModule('network/messageProcessor.ts', {'@/babylon/monsters/monsterManager': {MonsterManager}})
    const move = [7, 1, 2, 3, 4, 2, 5, 6], stop = [7, 3, 4, true]
    await MessageProcessor.processResponse([{t: 4, d: move}, {t: 10, d: stop}])
    assert.equal(movePacket, move)
    assert.equal(stopPacket, stop)
    assert.deepEqual(move, [7, 1, 2, 3, 4, 2, 5, 6])
})

test('monster confirmations reuse points, preserve progress and handle look-ahead and teleport stops', async () => {
    const core = await import('@babylonjs/core/index.js')
    const Utils = {calculateCharacterYPos: x => x / 2,
        getAngleBetweenPoints: (a, b) => Math.atan2(-(b.z - a.z), b.x - a.x)}
    const {Monster} = loadModule('babylon/monsters/monster.ts', {'@babylonjs/core': core, '@/utils/utils': {Utils}})
    const {MonsterManager: manager} = loadModule('babylon/monsters/monsterManager.ts', {
        '@/utils/utils': {Utils}, '@/babylon/npc/npcManager': {NpcManager: {guards: new Map()}},
    })
    const mob = Object.create(Monster.prototype)
    Object.assign(mob, {pos: core.Vector3.Zero(), targetPoint: null, nextTargetPoint: null,
        mobType: {boxSize: .8}, model: {initialized: false, setWeaponTrailEnabled() {}, node: {position: core.Vector3.Zero()},
            snapToPosition() {this.node.position.copyFrom(mob.pos)}}})
    mob.resolveStepMark = () => {}
    manager.monsters.set(1, mob)
    mob.model.setHasAggro = () => {}
    manager.addMonster(1, 70, {x: 0, z: 0}, 100, [5, 0, 2.5, 6, 0, 1])
    assert.equal(mob.isRunning, true)
    assert.equal(mob.nextTargetPoint.x, 6)
    manager.monsterMove([1, 0, 0, 5, 0, 1, 6, 0])
    assert.equal(mob.isRunning, false)
    const target = mob.targetPoint, next = mob.nextTargetPoint
    mob.pos.x = 2
    for (let i = 0; i < 10000; i++) manager.monsterMove([1, 0, 0, 5, 0, 1, 6, 0])
    assert.equal(mob.targetPoint, target)
    assert.equal(mob.nextTargetPoint, next)
    assert.equal(mob.pos.x, 2, 'confirmation must not rewind interpolated motion')
    mob.resolveMovement(3, 0)
    assert.equal(mob.targetPoint, next)
    assert.equal(mob.nextTargetPoint, null)
    manager.monsterMove([1, 5, 0, 6, 0, 1.75, 1])
    assert.equal(mob.isRunning, true)
    assert.equal(mob.nextTargetPoint, null)
    assert.equal(mob.targetPoint, next)
    assert.equal(mob.pos.x, 5)
    mob.model.initialized = true
    manager.monsterMoveStop([1, 20, 4, true])
    assert.equal(mob.isRunning, false)
    assert.equal(mob.targetPoint, null)
    assert.equal(mob.nextTargetPoint, null)
    assert.equal(mob.moveAngle, null)
    assert.deepEqual(mob.model.node.position.asArray(), [20, 10, 4])
    manager.monsterMove([1, 20, 4, 21, 4, 2])
    assert.equal(mob.targetPoint.x, 21)
    assert.equal(mob.nextTargetPoint, null)

    manager.monsterMove([1, 20, 4, 20.3, 4.3, 3.2])
    mob.resolveMovement(0.1, 100)
    assert.ok(Math.abs(Math.hypot(mob.pos.x - 20, mob.pos.z - 4) - 0.32) < 1e-8)
    assert.equal(mob.targetPoint.x, 20.3)
    mob.resolveMovement(0.1, 200)
    assert.deepEqual([mob.pos.x, mob.pos.z], [20.3, 4.3])
    assert.equal(mob.targetPoint, null)
})

test('a returning monster is already at its current position when its model becomes visible again', async t => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    t.after(() => { scene.dispose(); engine.dispose() })
    const template = {
        deactivateClone(clone) { clone.node.setEnabled(false) },
        activateClone(clone) {
            assert.deepEqual(clone.node.position.asArray(), [18, 3, 12])
            clone.node.setEnabled(true)
        },
    }
    const dependencies = {
        '@babylonjs/core': core,
        '@/utils/utils': {Utils: {calculateCharacterYPos: x => x >= 18 ? 3 : 0}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {getSnowSurfaceHeight: () => undefined}},
        '@/babylon/scene/activeMeshFreezer': {ActiveMeshFreezer: {setSkeletonActive() {}}},
        '@/babylon/monsters/monsterLoader': {MonsterLoader: {monsterTemplates: new Map([[1, template]])}},
    }
    const {Monster} = loadModule('babylon/monsters/monster.ts', dependencies)
    const {MonsterModel} = loadModule('babylon/monsters/monsterModel.ts', dependencies)
    const mob = new Monster(1, {boxSize: 0.7}, 4, 5, 100)
    const model = mob.model = new MonsterModel(mob.mobType, mob)
    model.node = model.mesh = new core.Mesh('body', scene)
    model.template = {id: 1, node: model.node}
    model.animation = new core.AnimationGroup('source', scene)
    model.initialized = true
    model.snapToPosition()
    mob.setVisible(false)
    mob.pos.set(18, 0, 12)
    mob.setTargetPoint(19, 12)
    mob.setVisible(true)
    assert.ok(model.node.isEnabled())
    assert.deepEqual(mob.pos.asArray(), [18, 3, 12])
    assert.equal(mob.targetPoint.x, 19)
})

test('all monster models sink visually into snow at the rendered position', () => {
    const {MonsterModel} = loadModule('babylon/monsters/monsterModel.ts', {
        '@/babylon/world/worldRenderer': {WorldRenderer: {getSnowSurfaceHeight: (x, z) => x === 4 && z === 2 ? 0 : undefined}},
    })
    for (const id of [1101, 1102, 110, 70]) {
        const model = Object.create(MonsterModel.prototype)
        const position = {x: 0, y: 0, z: 0, copyFrom(pos) {Object.assign(this, pos)}}
        const pos = {x: 3.8, y: 2, z: 2.2}
        Object.assign(model, {type: {id}, parent: {pos, logicYpos: 2, moveSpeed: 3.2, lookAngle: null},
            node: {position}, mesh: {computeWorldMatrix() {}}})
        model.snapToPosition()
        assert.equal(position.y, 1.9)

        // The network position has crossed the boundary while the visible body is still on snow.
        pos.x = 5
        model.resolveMovement(0)
        assert.equal(position.y, 1.9)
        position.x = 4.6
        model.resolveMovement(0)
        assert.equal(position.y, 2)
        assert.equal(pos.y, 2)
    }
})

test('reroutes and ordinary stops keep the visible step bounded at different frame rates', async () => {
    const core = await import('@babylonjs/core/index.js')
    const dependencies = {
        '@babylonjs/core': core,
        '@/utils/utils': {Utils: {calculateCharacterYPos: () => 0}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {getSnowSurfaceHeight: () => undefined}},
        '@/babylon/npc/npcManager': {NpcManager: {guards: new Map()}},
    }
    const {Monster} = loadModule('babylon/monsters/monster.ts', dependencies)
    const {MonsterModel} = loadModule('babylon/monsters/monsterModel.ts', dependencies)
    const {MonsterManager} = loadModule('babylon/monsters/monsterManager.ts', dependencies)
    const type = {id: 1101, boxSize: 1}
    const mob = new Monster(1, type, 0, 0, 100)
    const model = Object.assign(Object.create(MonsterModel.prototype), {
        type, parent: mob, initialized: true, modelYAngleOffset: Math.PI / 4,
        node: {position: core.Vector3.Zero(), rotation: core.Vector3.Zero()},
        mesh: {computeWorldMatrix() {}, getWorldMatrix: () => core.Matrix.IdentityReadOnly},
        rotationQuaternion: core.Quaternion.Identity(), equipSet: new Set(), walkAnim: {},
        doWalk() {this.walking = true}, doIdle() {this.walking = false},
    })
    mob.model = model
    MonsterManager.monsters.set(mob.id, mob)
    const frame = (dt, walking) => {
        const before = model.node.position.clone()
        model.onFrame(dt, walking)
        assert.ok(core.Vector3.Distance(before, model.node.position) <= 4 * dt + 1e-8)
    }
    MonsterManager.monsterMove([mob.id, 0.9, 0.1, 1, 1, 3.2])
    assert.equal(model.node.position.x, 0)
    frame(1 / 60, true)
    frame(0.1, true)

    MonsterManager.monsterMoveStop([mob.id, 0.9, 0.75])
    frame(1 / 60, false)
    assert.equal(model.walking, true)
    for (let i = 0; i < 60; i++) frame(1 / 60, false)
    assert.equal(model.walking, false)
    assert.ok(core.Vector3.Distance(model.node.position, mob.pos) < .001)
})

test('a monster walks its rendered body to a position correction after an attack', async () => {
    const core = await import('@babylonjs/core/index.js')
    const dependencies = {
        '@babylonjs/core': core,
        '@/babylon/monsters/codebook/monsterCodebook': {MonsterGroups: {PALE: {id: 3}}},
        '@/utils/utils': {Utils: {calculateCharacterYPos: () => 0}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {getSnowSurfaceHeight: () => undefined}},
        '@/babylon/npc/npcManager': {NpcManager: {guards: new Map()}},
        '@/babylon/audio/audioManager': {AudioManager: {monsterIdleSounds: new Map()}},
        '@/babylon/scene/renderer': {Renderer: {animationSpeedRatio: 1}},
    }
    const {Monster} = loadModule('babylon/monsters/monster.ts', dependencies)
    const {MonsterModel} = loadModule('babylon/monsters/monsterModel.ts', dependencies)
    const {MonsterManager} = loadModule('babylon/monsters/monsterManager.ts', dependencies)
    const {MeshAnimation} = loadModule('babylon/animations/animation.ts', dependencies)
    const clip = () => new MeshAnimation({isStarted: false,
        start() {this.isStarted = true}, stop() {this.isStarted = false},
        pause() {}, goToFrame() {}, setWeightForAllAnimatables() {},
    }, 0, 60)
    const mobType = {id: 70, boxSize: 0.7, walkAnimSpeed: 1}
    const mob = new Monster(1, mobType, 17, 16, 100)
    const model = Object.assign(Object.create(MonsterModel.prototype), {
        parent: mob, type: mobType, template: {}, initialized: true, modelYAngleOffset: Math.PI / 4,
        node: {position: mob.pos.clone(), rotation: core.Vector3.Zero()},
        mesh: {computeWorldMatrix() {}, getWorldMatrix: () => core.Matrix.IdentityReadOnly, isEnabled: () => true},
        rotationQuaternion: core.Quaternion.Identity(),
        walkAnim: clip(), idleAnim: clip(), activeAnims: new Set(), equipSet: new Set(),
        setWeaponTrailEnabled() {}, updateFootsteps() {},
    })
    mob.model = model
    MonsterManager.monsters.set(mob.id, mob)
    mob.autoAttackEnd = 1800
    const frameDuration = 1 / 60
    const frame = time => {
        mob.onFrame(frameDuration, time)
        mob.onAnimFrame()
    }
    frame(1790)
    assert.equal(model.walkAnim.running, false)
    frame(1800)
    MonsterManager.monsterMoveStop([mob.id, 16, 16])
    assert.equal(mob.pos.x, 16)
    assert.equal(mob.targetPoint, null)
    assert.equal(model.node.position.x, 17)
    frame(1817)
    assert.ok(model.node.position.x < 17 && model.node.position.x > 16.95)
    assert.ok(model.walkAnim.running && model.walkAnim.weight > 0)
    assert.equal(mob.pos.x, 16)

    for (let i = 2; i <= 30; i++) frame(1800 + i * 1000 / 60)
    assert.ok(model.node.position.x > 16.1)
    assert.equal(model.walkAnim.running, true, 'the correction continues after the activation window')
    for (let i = 31; i <= 100; i++) frame(1800 + i * 1000 / 60)
    assert.ok(Math.abs(model.node.position.x - 16) < 0.001)
    assert.equal(model.walkAnim.running, false)
    assert.equal(model.idleAnim.running, true)
})

test('NPCs keep walking across waypoints and guard teleports still snap the model', async () => {
    const core = await import('@babylonjs/core/index.js')
    const Utils = {calculateCharacterYPos: () => 3, roundToTwoDecimals: value => Math.round(value * 100) / 100}
    const {default: Character} = loadModule('babylon/character/character.ts', {'@babylonjs/core': core, '@/utils/utils': {Utils}})
    const {Npc, Guard} = loadModule('babylon/npc/npc.ts', {'@babylonjs/core': core,
        '@/babylon/character/character': {default: Character}})
    const {NpcManager: manager} = loadModule('babylon/npc/npcManager.ts', {'@/utils/utils': {Utils}})
    const npc = Object.create(Npc.prototype)
    let stops = 0
    Object.assign(npc, {pos: core.Vector3.Zero(), serverMoveTargets: [], resolveStepMark() {},
        model: {onFrame() {}, startWalkAnimation() {}, stopAnimation() {stops++}, stopAllStepSounds() {}}})
    manager.npcs.set(1, npc)
    manager.npcMove([1, 0, 0, 1, 0, 2, 1, 1])
    const target = npc.serverMoveTargets[0]
    npc.onFrame(.25, 250, false)
    const progress = npc.pos.x
    manager.npcMove([1, 0, 0, 1, 0, 2, 1, 1])
    assert.equal(npc.serverMoveTargets[0], target)
    assert.equal(npc.pos.x, progress)
    for (let n = 2; n <= 4; n++) npc.onFrame(.25, n * 250, false)
    assert.equal(npc.pos.x, 1)
    assert.equal(npc.pos.z, 0)
    assert.equal(stops, 0)
    manager.npcMove([1, 1, 0, 1, 1, 2])
    manager.npcMoveStop([1, 1, 1, -Math.PI / 2])
    for (let n = 5; n <= 7; n++) npc.onFrame(.25, n * 250, false)
    assert.deepEqual([npc.pos.x, npc.pos.z], [1, 1])
    assert.equal(stops, 1)

    const guard = Object.create(Guard.prototype)
    Object.assign(guard, {pos: core.Vector3.Zero(), serverMoveTargets: []})
    manager.guards.set(2, guard)
    manager.guardMove([2, 1, 2, 4, 6, 1])
    const guardTarget = guard.movementTarget
    manager.guardMove([2, 1, 2, 4, 6, 1])
    assert.equal(guard.movementTarget, guardTarget)
    let snaps = 0
    guard.model = {stopAnimation() {}, stopAllStepSounds() {}, snapToParentPosition() {snaps++}}
    manager.guardMoveStop([2, 20, 21, true])
    assert.equal(snaps, 1)
    assert.equal(guard.movementTarget, null)
    assert.equal(guard.getActualSpeed(), 0)
    assert.equal(guard.pos.y, 3)
})

test('authoritative corrections refresh local terrain height while small moving drift stays ignored', () => {
    let stops = 0, heights = 0
    const char = {id: 1, pos: {x: 0, y: 0, z: 0}, logicYpos: 0, getBoxSize: () => .8,
        stopMovementLocally() {stops++}, setMoveAngle() {}, setActualSpeed() {}, setMoveType() {}}
    const MyPlayer = {myChar: char}
    const Utils = {calculateCharacterYPos: (x, z) => {heights++; return x + z}}
    const {CharacterManager: manager} = loadModule('babylon/character/characterManager.ts', {
        '@/data/myPlayer': {MyPlayer}, '@/utils/utils': {Utils},
    })
    manager.charMove([1, .2, .2, 1, 2, 'W'])
    assert.equal(heights, 0)
    assert.equal(char.pos.x, 0)
    manager.charMove([1, 3, 4, 1, 2, 'W'])
    assert.equal(char.logicYpos, 7)
    manager.charMove([1, 3.1, 4.1, null, 0, 'N'])
    assert.equal(stops, 1)
    assert.ok(Math.abs(char.logicYpos - 7.2) < 1e-10)
    const {MessageProcessor: processor} = loadModule('network/messageProcessor.ts', {
        '@/data/myPlayer': {MyPlayer}, '@/utils/utils': {Utils},
    })
    processor.charMoveDesynced([1, 10, 20, 1, 2])
    assert.equal(char.logicYpos, 30)
})

test('Ice Cavern supports both boots without moving the player or applying the outdoor snow sink', async () => {
    const core = await import('@babylonjs/core/index.js')
    const engine = new core.NullEngine()
    const scene = new core.Scene(engine)
    const Lights = {indoor: true}
    const block = {type: 56, snowed: false}
    const MyPlayer = {worldId: 2, myChar: {pos: core.Vector3.Zero(), logicYpos: .06, yMoveSpeed: 15,
        getMoveAngle: () => null, getLookAngle: () => null, isPushThroughVisualActive: () => false}}
    let platform = 0, slope = .2
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {
        '@/data/myPlayer': {MyPlayer}, '@/babylon/scene/lights': {Lights},
        '@/data/worldDataManager': {WorldDataManager: {worldDataMap: new Map([[2, {blockMap: [[block]]}]])}},
        '@/babylon/world/worldRenderer': {WorldRenderer: {snowCoverMask: new Set()}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 0}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {getWalkableHeightAtPoint: () => platform}},
        '@/babylon/world/terrainManager': {TerrainManager: {currentCavern: {sampleWalkSurface: (x, z) => .06 + slope * z}}},
        '@game/world/cavernTerrain': loadModule('../../../server/darkenlight_server/src/world/cavernTerrain.ts', {}),
    })
    try {
        const node = new core.TransformNode('actor', scene)
        const body = new core.TransformNode('body', scene)
        body.parent = node
        const foot = z => {
            const joint = new core.TransformNode('foot', scene)
            joint.parent = body
            joint.scaling.setAll(.3)
            joint.position.set(0, .048, z)
            return joint
        }
        const model = Object.assign(Object.create(CharacterModel.prototype), {
            node, model: body, parent: MyPlayer.myChar, leftFoot: foot(-.2), rightFoot: foot(.2),
            deathSink: 0, deathSinkTarget: 0, checkActiveStepSound() {}, isActive: () => true,
            advanceAnimationBlend() {}, sittingIdleAnim: {},
        })
        const {CharacterEnvironment} = loadModule('babylon/character/characterEnvironment.ts', {'@babylonjs/core': core})
        const environment = new CharacterEnvironment()
        model.outfit = {environment}
        for (const sign of [1, -1]) {
            slope = sign * .2
            for (let frame = 0; frame < 5; frame++) {
                scene.incrementRenderId()
                model.onFrame(.1)
                assert.ok(body.position.y > .05 && body.position.y < .055, String(body.position.y))
                assert.equal(node.position.y, .06)
                assert.equal(MyPlayer.myChar.pos.y, .06)
            }
        }
        assert.ok(Math.abs(environment.bootFrost - 0.1) < 1e-6)
        model.resolveModelHeight(9)
        assert.equal(environment.bootFrost, 1)
        platform = 1
        model.resolveModelHeight(0)
        assert.equal(body.position.y, 0)
        platform = 0
        block.type = 53
        model.resolveModelHeight(5)
        assert.equal(environment.bootFrost, 0.5)
        block.type = 56
        model.resolveModelHeight(2)
        assert.equal(environment.bootFrost, 0.7)
        model.resolveModelHeight(5)
        assert.equal(environment.bootFrost, 1)
        block.type = 53
        model.resolveModelHeight(0)
        assert.equal(body.position.y, 0)
        block.snowed = true
        Lights.indoor = false
        block.type = 3
        model.resolveModelHeight(10)
        assert.equal(environment.bootFrost, 0)
        assert.equal(body.position.y, -.025)
    } finally { engine.dispose() }
})

test('character interpolation cannot overshoot even during a long push-through frame', async () => {
    const core = await import('@babylonjs/core/index.js')
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {})
    for (const dt of [1 / 140, 1 / 30, .1, .25]) {
        const model = Object.create(CharacterModel.prototype)
        model.parent = {pos: new core.Vector3(10, 0, 10), logicYpos: 5, yMoveSpeed: 12,
            isPushThroughVisualActive: () => true}
        model.node = {position: core.Vector3.Zero(), markAsDirty() {}, computeWorldMatrix() {}}
        model.moveModel(dt)
        assert.ok(model.node.position.x > 0 && model.node.position.x <= 10)
        assert.ok(model.node.position.z > 0 && model.node.position.z <= 10)
        assert.ok(model.node.position.y > 0 && model.node.position.y <= 5)
    }
})

async function movementFixture(movementUtils) {
    const core = await import('@babylonjs/core/index.js')
    const CharacterActions = {AUTO_ATTACK: {name: 'AUTO_ATTACK'}}
    const MyPlayer = {worldId: 1, activeAction: CharacterActions.AUTO_ATTACK}
    const moves = []
    let blocked = false
    const shared = {
        '@/data/myPlayer': {MyPlayer},
        '@/utils/utils': {Utils: movementUtils ?? {
            ...loadModule('utils/utils.ts', {'@babylonjs/core': core}).Utils,
            getMovementBlockingEntity: () => null,
            roundToTwoDecimals: value => Math.round(value * 100) / 100,
            calculateCharacterYPos: () => 0,
            isMovementCollision: (size, from, to) => typeof blocked === 'function' ? blocked(from, to) : blocked,
        }},
    }
    const {default: Character} = loadModule('babylon/character/character.ts', {
        ...shared,
        './movementPath': loadModule('babylon/character/movementPath.ts', {...shared, '@babylonjs/core': core}),
        '@babylonjs/core': core,
        '@/data/actions/characterActions': {CharacterActions},
        '@/settings/settings': {Settings: {isDetalLevelLow: () => true}},
        '@/data/worldDataManager': {WorldDataManager: {worldDataMap: new Map([[1, {worldSize: 64}], [2, {worldSize: 1024}]])}},
        '@/network/connector': {Connector: {sendMoveMessage: ({d: [x, z, angle, type]}) => moves.push({x, z, angle, type})}},
        '@/network/messages': loadModule('network/messages.ts', shared),
    })
    const char = Object.create(Character.prototype)
    const target = {pos: new core.Vector3(15, 0, 10)}
    Object.assign(char, {pos: new core.Vector3(10, 0, 10), boxSize: 0.8, autoAttackTarget: target, moveAngle: null,
        walkSpeed: 3, runSpeed: 6, serverMoveTargets: []})
    MyPlayer.myChar = char
    MyPlayer.actionTarget = target
    return {core, char, target, MyPlayer, moves, setBlocked(value) {blocked = value}}
}

for (const [action, range] of [['AUTO_ATTACK', 1.6], ['MAGIC_ARROW', 6], ['BURNING_FLAMES', 6]]) {
    test(action + ' stops within simulation range even across rounded diagonal coordinates', async () => {
        const {char, target, MyPlayer, moves} = await movementFixture()
        if (action !== 'AUTO_ATTACK') {
            MyPlayer.activeAction = {name: action}
            char.autoAttackTarget = null
        }
        // The monster stops at (20.049, 20.049), sent to the client as (20, 20).
        target.pos.set(20, 0, 20)
        for (const extra of [0.5, 0.19, -0.01]) {
            const start = 20 - (range + extra) / Math.SQRT2
            char.pos.set(start, 0, start)
            moves.length = 0
            char.startCombatApproach(target, range, 'R')
            for (let frame = 1; frame <= 4 && char.movementPath; frame++) {
                char.onFrame(1 / 30, frame * 1000 / 30, true)
            }
            const stop = moves.at(-1)
            assert.equal(stop?.angle, null)
            assert.ok(Math.hypot(20.049 - stop.x, 20.049 - stop.z) <= range, 'initial distance ' + (range + extra))
        }
    })
}

function followPath(char, onStep) {
    assert.ok(char.movementPath)
    for (let frame = 1; frame <= 180 && char.movementPath; frame++) {
        const previous = char.pos.clone()
        char.onFrame(1 / 30, frame * 1000 / 30, true)
        assert.ok(Math.hypot(previous.x - char.pos.x, previous.z - char.pos.z) <= 0.201)
        onStep?.(char.pos, frame)
    }
    assert.equal(char.movementPath, null)
}

test('held movement slides along a wall at full speed then resumes the input heading', async () => {
    const {char, moves, setBlocked, MyPlayer} = await movementFixture()
    MyPlayer.actionTarget = null
    const wall = p => p.x > 10 && p.z < 11.55
    setBlocked((_, pos) => wall(pos))
    char.startMove('R', -Math.PI / 2)
    for (let frame = 1; frame <= 24; frame++) {
        const {x, z} = char.pos
        char.onFrame(1 / 60, frame * 1000 / 60, true)
        assert.ok(!wall(char.pos))
        assert.ok(Math.abs(Math.hypot(char.pos.x - x, char.pos.z - z) - .1) < 1e-8)
        assert.ok(char.pos.z > z && char.pos.x >= x)
    }
    assert.ok(char.pos.x > 10.5)
    assert.equal(moves.length, 3)
    assert.ok(Math.sin(moves[1].angle) < -.99)
    assert.equal(moves.at(-1).angle, moves[0].angle)
})

test('a stepped rock produces a single smooth sidestep without steering into each notch', async () => {
    const {char, moves, MyPlayer, setBlocked} = await movementFixture()
    MyPlayer.actionTarget = null
    const rock = p => (p.x > 10 && p.z < 10.25) || (p.x > 10.22 && p.z < 10.55) || (p.x > 10.45 && p.z < 10.85)
    setBlocked((_, pos) => rock(pos))
    for (const fps of [30, 60, 120]) {
        char.pos.set(10, 0, 10)
        moves.length = 0
        char.startMove('R', -Math.PI / 4)
        for (let frame = 1; frame <= fps / 2; frame++) {
            const before = char.getLookAngle()
            char.onFrame(1 / fps, frame * 1000 / fps, true)
            const turn = char.getLookAngle() - before
            const yaw = Math.atan2(Math.sin(turn), Math.cos(turn))
            assert.ok(Math.abs(yaw) <= 16 / fps, 'automatic turns must not snap')
            assert.ok(moves.length === 2 ? yaw <= 0 : yaw >= 0, 'turn out once, then back toward the cursor')
            assert.ok(!rock(char.pos))
        }
        assert.equal(moves.length, 3)
        assert.equal(moves[2].angle, moves[0].angle)
        assert.ok(char.pos.x > 11.9 && char.pos.z < 11.1)
        char.stopMove()
    }
})

test('manual steering immediately overrides a slide even while the model is turning', async () => {
    const {char, MyPlayer, setBlocked} = await movementFixture()
    MyPlayer.actionTarget = null
    setBlocked((_, p) => p.x > 10 && p.z < 10.5)
    char.startMove('R', -Math.PI / 4)
    char.onFrame(1 / 60, 17, true)
    const {x, z} = char.pos
    assert.ok(z > 10)
    char.startMove('R', 3 * Math.PI / 4)
    char.onFrame(1 / 60, 34, true)
    assert.ok(char.pos.x < x && Math.abs(char.pos.z - z) < .001)
    assert.equal(char.getLookAngle(), char.inputAngle)
})

test('manual movement picks the closer open side of a protrusion across frame rates', async () => {
    const {char, MyPlayer, setBlocked} = await movementFixture()
    MyPlayer.actionTarget = null
    for (const sign of [-1, 1]) for (const fps of [30, 60, 120]) {
        char.pos.set(10, 0, 10)
        const wall = p => p.x > 10 && sign * (p.z - 10) < .7 && sign * (p.z - 10) > -1.3
        setBlocked((_, pos) => wall(pos))
        char.startMove('W', -Math.PI / 4)
        for (let frame = 1; frame <= fps; frame++) {
            char.onFrame(1 / fps, frame * 1000 / fps, true)
            assert.ok(!wall(char.pos))
        }
        assert.ok(char.pos.x > 12)
        assert.ok(sign * (char.pos.z - 10) >= .7 && Math.abs(char.pos.z - 10) < .85)
        char.stopMove()
    }
})

test('a slight inward heading clears an inside corner and follows the outer edge', async () => {
    const {char, MyPlayer, setBlocked} = await movementFixture()
    MyPlayer.actionTarget = null
    const wall = p => p.z < 10 || (p.x > 10 && p.x < 11.6 && p.z < 10.65)
    setBlocked((_, pos) => wall(pos))
    char.startMove('W', Math.PI / 9 - Math.PI / 4)
    for (let frame = 1; frame <= 90; frame++) {
        char.onFrame(1 / 60, frame * 1000 / 60, true)
        assert.ok(!wall(char.pos))
    }
    assert.ok(char.pos.x > 13, char.pos.toString())
})

test('a head-on solid wall stops movement without sideways drift, steering or an opening frees it', async () => {
    const {char, MyPlayer, moves, setBlocked} = await movementFixture()
    MyPlayer.actionTarget = null
    let checks = 0
    setBlocked((_, p) => {checks++; return p.x > 10})
    char.startMove('R', -Math.PI / 4)
    for (let i = 1; i <= 30; i++) char.onFrame(1 / 60, i * 1000 / 60, true)
    assert.deepEqual([char.pos.x, char.pos.z], [10, 10])
    assert.equal(moves.at(-1).angle, null)
    assert.ok(checks < 350)
    char.startMove('R', -Math.PI / 2)
    char.onFrame(1 / 60, 517, true)
    assert.ok(char.pos.z > 10)
    setBlocked(false)
    char.onFrame(1 / 60, 534, true)
    assert.ok(char.pos.x > 10)
    char.stopMove()
    assert.equal(char.getMoveAngle(), null)
})

test('holding up clears the stepped wall at Greyvein Mines 136/25', async () => {
    const {char, MyPlayer, setBlocked} = await movementFixture()
    MyPlayer.worldId = 2
    MyPlayer.actionTarget = null
    const blocked = (_, p) => (p.x >= 135.75 && p.x < 135 + 11 / 12 && p.z >= 25 + 1 / 12 && p.z < 25.25)
        || (p.x < 136.25 && p.z >= 25.25) || (p.x < 136.6 && p.z >= 25.4)
    setBlocked(blocked)
    for (const fps of [30, 60, 120]) {
        char.pos.set(135.7, 19, 25.2)
        char.startMove('R', -Math.PI / 2)
        for (let frame = 1; frame <= fps * 0.75; frame++) {
            char.onFrame(1 / fps, frame * 1000 / fps, true)
            assert.ok(!blocked(null, char.pos))
        }
        assert.ok(char.pos.x > 137.5 && char.pos.z > 26.5, `stuck at ${char.pos} at ${fps} FPS`)
        char.stopMove()
    }
})

test('redirecting a run keeps the same animation and footfalls until the new destination', async () => {
    const {char, moves, MyPlayer} = await movementFixture()
    MyPlayer.actionTarget = null
    const {CharacterModel} = loadModule('babylon/character/characterModel.ts', {
        './humanModelRig': {HUMAN_ANIMATION_SPEED: {run: 1}},
    })
    const events = []
    char.model = Object.assign(Object.create(CharacterModel.prototype), {
        isActive: () => true, onFrame() {}, runAnim: {isPlaying: true},
        transitionToAnimation() {events.push('run')},
        stopAnimation() {this.actualAnim = null; events.push('idle')},
        stopAllStepSounds() {events.push('silence')},
    })
    char.moveToPoint(17, 10, 'R')
    char.onFrame(.1, 100, true)
    char.moveToPoint(11, 16, 'R')
    char.onFrame(.1, 200, true)
    assert.deepEqual(events, ['run'])
    assert.ok(char.pos.z > 10)
    assert.ok(moves.every(move => move.angle !== null && move.type === 'R'))
    followPath(char)
    assert.deepEqual([char.pos.x, char.pos.z], [11, 16])
    assert.deepEqual(events, ['run', 'idle', 'silence'])
    assert.equal(moves.at(-1).angle, null)
})

test('an interaction path detours around a wall, stops within reach and sends the stop before use', async () => {
    const {char, moves, setBlocked} = await movementFixture()
    const wall = p => p.x > 11.2 && p.x < 12.8 && p.z < 11.8
    const distance = p => Math.hypot(p.x - 16, p.z - 10)
    setBlocked((_, pos) => wall(pos) || distance(pos) < 1)
    let used = 0
    char.moveToPoint(16, 10, 'R', {range: 1.5, onArrival() {
        assert.equal(char.movementPath, null)
        assert.equal(moves.at(-1).angle, null)
        assert.ok(distance(moves.at(-1)) <= 1.5)
        used++
    }})
    followPath(char, pos => assert.ok(!wall(pos) && distance(pos) >= 1))
    assert.equal(used, 1)
})

test('replacing, interrupting or failing an interaction path never uses the old object', async () => {
    const {char, setBlocked} = await movementFixture()
    const interaction = {range: 2, onArrival() {assert.fail('stale arrival')}}
    char.moveToPoint(16, 10, 'R', interaction)
    char.onFrame(.1, 100, true)
    char.moveToPoint(16, 10, 'R')
    followPath(char)
    char.moveToPoint(10, 10, 'R', interaction)
    char.cancelInteractionMove()
    assert.equal(char.movementPath, null)
    char.moveToPoint(10, 10, 'R', interaction)
    setBlocked((_, pos) => pos.x < 14)
    followPath(char)
    assert.ok(char.pos.x >= 14)
})

test('a ground click detours around a wall and stops at the exact point, independently of combat', async () => {
    const {char, moves, setBlocked} = await movementFixture()
    const blocked = p => p.x > 11.2 && p.x < 12.8 && p.z < 11.8
    setBlocked((_, pos) => blocked(pos))
    char.moveToPoint(14.25, 10.37, 'R')
    char.cancelCombatApproach()
    followPath(char, pos => assert.ok(!blocked(pos)))
    assert.deepEqual([char.pos.x, char.pos.z], [14.25, 10.37])
    assert.equal(moves.at(-1).angle, null)
    assert.equal(moves.filter(m => m.angle === null).length, 1)
})

test('a blocked ground click stops beside the wall at the clicked height along it', async () => {
    const {char, moves, setBlocked, MyPlayer} = await movementFixture()
    MyPlayer.actionTarget = null
    let probes = 0
    setBlocked((_, pos) => {probes++; return pos.x >= 12.19})
    char.moveToPoint(14.55, 13.38, 'R')
    followPath(char, pos => assert.ok(pos.x < 12.19))
    assert.ok(Math.hypot(char.pos.x - 12.19, char.pos.z - 13.38) < .012, char.pos.toString())
    assert.equal(moves.at(-1).angle, null)
    assert.equal(moves.filter(move => move.angle === null).length, 1)
    assert.ok(probes < 15000)
    char.moveToPoint(14.55, 13.38, 'R')
    assert.equal(char.getMoveAngle(), null, 'already at the nearest reachable point')
})

test('a click can reach the exact point through a gap between tile centers', async () => {
    const {char, setBlocked, MyPlayer} = await movementFixture()
    MyPlayer.actionTarget = null
    const blocked = p => p.x >= 11.2 && p.x <= 12.8 && (p.z < 10.3 || p.z > 10.7)
    setBlocked((_, pos) => blocked(pos))
    char.moveToPoint(14, 10.05, 'R')
    followPath(char, pos => assert.ok(!blocked(pos)))
    assert.deepEqual([char.pos.x, char.pos.z], [14, 10.05])
})

test('a new obstacle during point movement shortens the route without retrying the blocked end', async () => {
    const {char, moves, setBlocked, MyPlayer} = await movementFixture()
    MyPlayer.actionTarget = null
    char.moveToPoint(15, 10, 'R')
    setBlocked((_, pos) => pos.x >= 12.15)
    followPath(char, pos => assert.ok(pos.x < 12.15))
    assert.ok(char.pos.x > 12.14)
    assert.equal(moves.at(-1).angle, null)
})

test('ground movement can replace pursuit, change destination, stop or fail without drifting', async () => {
    const {char, target, MyPlayer, setBlocked} = await movementFixture()
    char.startCombatApproach(target, 1.6, 'R')
    MyPlayer.actionTarget = null
    char.moveToPoint(10, 14, 'W')
    char.onFrame(.1, 100, true)
    assert.equal(char.pos.z, 10.3)
    char.moveToPoint(11.25, 11.25, 'W')
    followPath(char)
    assert.deepEqual([char.pos.x, char.pos.z], [11.25, 11.25])
    char.moveToPoint(10, 14, 'W')
    char.cancelPointMove()
    assert.equal(char.getMoveAngle(), null)
    char.moveToPoint(14, 14, 'R')
    setBlocked(true)
    char.moveToPoint(10, 14, 'W')
    assert.equal(char.getMoveAngle(), null)
    assert.equal(char.movementPath, null)
})

test('combat path detours around a protruding wall from a fractional start and stops in melee range', async () => {
    const {char, target, moves, setBlocked} = await movementFixture()
    char.pos.set(10.27, 0, 10.36)
    const inWall = p => p.x > 11.2 && p.x < 12.8 && p.z < 11.8
    setBlocked((_, pos) => inWall(pos))
    char.startCombatApproach(target, 1.6, 'R')
    let maxZ = 0
    followPath(char, pos => {
        assert.ok(!inWall(pos))
        maxZ = Math.max(maxZ, pos.z)
    })
    assert.ok(maxZ >= 11.8)
    assert.ok(Math.hypot(char.pos.x - 15, char.pos.z - 10) <= 1.6)
    assert.equal(moves.at(-1).angle, null)
    assert.equal(moves.filter(m => m.angle === null).length, 1)
})

test('real terrain collision routes around a cliff including its safety margin', async () => {
    const flat = {height: 1, totalHeight: 1, walkHeight: 1}
    const map = Array.from({length: 64}, () => Array(64).fill(flat))
    for (let z = 1; z <= 11; z++) map[12][z] = {height: 4, totalHeight: 4, walkHeight: 4}
    const none = () => null
    const {Utils} = loadModule('utils/utils.ts', {
        '@babylonjs/core': await import('@babylonjs/core/index.js'),
        '@/data/worldDataManager': {WorldDataManager: {getBlockMap: () => map}},
        '@/data/myPlayer': {MyPlayer: {}},
        '@/babylon/scene/lights': {Lights: {indoor: false}},
        '@/babylon/world/statics/staticsManager': {StaticsManager: {
            getWalkableHeightAtTile: () => 0, walkableObjectsByTile: new Map(), getPointInStatic: none}},
        '@/babylon/world/buildings/buildingManager': {BuildingManager: {getFloorHeightAtTile: () => 0, getPointInBuilding: none}},
        '@/babylon/world/treeManager': {TreeManager: {getPointInTree: none}},
        '@/babylon/monsters/monsterManager': {MonsterManager: {isPointInMonster: none}},
        '@/babylon/character/characterManager': {CharacterManager: {isPointInCharacter: none}},
        '@/babylon/npc/npcManager': {NpcManager: {isPointInNpc: none}},
        '@game/world/statics/walkableBlock': loadModule('../../../server/darkenlight_server/src/world/statics/walkableBlock.ts', {}),
    })
    const {char, target, MyPlayer} = await movementFixture(Utils)
    char.pos.set(11.19, 0, 10.1)
    char.startCombatApproach(target, 1.6, 'R')
    followPath(char, pos => assert.ok(Math.abs(pos.x - 12) >= 0.8 || pos.z >= 11.8))
    assert.ok(Math.hypot(char.pos.x - 15, char.pos.z - 10) <= 1.6)

    MyPlayer.actionTarget = null
    char.pos.set(10, 0, 10)
    char.moveToPoint(11.45, 10.33, 'W')
    followPath(char, pos => assert.ok(pos.x <= 11.2))
    assert.ok(Math.hypot(char.pos.x - 11.2, char.pos.z - 10.33) < .012, char.pos.toString())

    char.pos.set(11.19, 0, 10.4)
    char.startMove('R', -Math.PI / 4)
    for (let frame = 1; frame <= 45; frame++) {
        char.onFrame(1 / 60, frame * 1000 / 60, true)
        assert.ok(Math.abs(char.pos.x - 12) >= .8 || char.pos.z >= 11.8)
    }
    assert.ok(char.pos.x > 14, char.pos.toString())
})

test('a new blocker and a moving target change the route without manual input', async () => {
    const {char, target, setBlocked} = await movementFixture()
    char.startCombatApproach(target, 1.6, 'R')
    setBlocked((_, pos) => pos.x > 11 && pos.x < 13 && pos.z < 12)
    followPath(char, (pos, frame) => {
        if (frame === 9) target.pos.set(16, 0, 14)
        assert.ok(pos.x <= 11 || pos.x >= 13 || pos.z >= 12)
    })
    assert.ok(Math.hypot(char.pos.x - 16, char.pos.z - 14) <= 1.6)
})

test('a corner hit between path samples forces a different first step', async () => {
    const {char, target, setBlocked} = await movementFixture()
    setBlocked((_, pos) => Math.hypot(pos.x - 10.2, pos.z - 10) < 0.02)
    char.startCombatApproach(target, 1.6, 'R')
    followPath(char)
    assert.ok(Math.hypot(char.pos.x - 15, char.pos.z - 10) <= 1.6)
})

test('a target already in range behind cover needs a reachable firing position', async () => {
    const {char, target, setBlocked} = await movementFixture()
    setBlocked((_, p) => p.x > 10.5 && p.x < 12.5 && p.z < 12)
    char.startCombatApproach(target, 6, 'R', [{x: 11, z: 10}, {x: 11, z: 12}, {x: 14, z: 11}])
    followPath(char)
    assert.deepEqual([char.pos.x, char.pos.z], [11, 12])
})

test('a sealed target cannot cause movement into the wall or an unbounded search', async () => {
    const {char, target, moves, setBlocked} = await movementFixture()
    let probes = 0
    setBlocked((_, pos) => {probes++; return pos.x >= 12 && pos.x <= 13})
    char.startCombatApproach(target, 1.6, 'R')
    assert.equal(moves.length, 0)
    assert.equal(char.getMoveAngle(), null)
    assert.ok(probes < 15000)
})

test('combat approach runs towards a moving target, stops in weapon range and reports a collision stop', async () => {
    const {core, char, target, MyPlayer, moves, setBlocked} = await movementFixture()

    char.startCombatApproach(target, 1.6, 'R')
    assert.equal(moves[0].type, 'R')
    assert.ok(Math.abs(moves[0].angle) < 0.01, 'The movement packet uses the world heading')
    char.onFrame(.25, 1000, true)
    assert.equal(char.pos.x, 11.5)

    target.pos.set(15, 0, 12)
    char.onFrame(1, 2000, true)
    assert.ok(char.pos.z > 10)
    assert.ok(Math.abs(core.Vector3.Distance(char.pos, target.pos) - 1.52) < 1e-9)
    assert.equal(moves.at(-1).angle, null)
    assert.equal(char.movementPath, null)

    target.pos.x += 2
    char.startCombatApproach(target, 1.6, 'R')
    const beforeCollision = char.pos.clone()
    setBlocked(true)
    char.onFrame(.1, 2100, true)
    assert.deepEqual(char.pos.asArray(), beforeCollision.asArray())
    assert.equal(moves.at(-1).angle, null)

    setBlocked(false)
    char.autoAttackTarget = null
    MyPlayer.activeAction = {name: 'HEALING_SPELL'}
    target.pos.set(char.pos.x + 9, 0, char.pos.z)
    char.startCombatApproach(target, 6, 'R')
    char.onFrame(1, 3100, true)
    assert.ok(Math.abs(target.pos.x - char.pos.x - 5.92) < 1e-9)
    assert.equal(moves.at(-1).angle, null)
    assert.equal(char.movementPath, null)

    target.pos.x += 3
    char.startCombatApproach(target, 6, 'R')
    MyPlayer.actionTarget = null
    MyPlayer.activeAction = null
    const beforeCancel = char.pos.clone()
    char.onFrame(.1, 3200, true)
    assert.deepEqual(char.pos.asArray(), beforeCancel.asArray())
    assert.equal(moves.at(-1).angle, null)
})
