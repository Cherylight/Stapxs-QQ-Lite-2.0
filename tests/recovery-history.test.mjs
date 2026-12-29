import assert from 'node:assert/strict'
import test from 'node:test'
import { readRecoveryHistory } from '../src/renderer/src/function/utils/recoveryHistory.ts'
import { countAppendedMessages } from '../src/renderer/src/function/utils/chatScrollAnchor.ts'

const row = id => ({ message_id: id, time: Math.floor(id / 3) })
const active = () => true

test('a chat opened during authentication asks for one latest page', async () => {
    const rows = await readRecoveryHistory(undefined, 'full', async (cursor, count) => {
        assert.deepEqual([cursor, count], [0, 20])
        return [row(1), row(2), row(2)]
    }, active)
    assert.deepEqual(rows, [row(1), row(2)])
})

test('overlapping cursor pages stop at the boundary and deduplicate same-second events', async () => {
    const rows = await readRecoveryHistory(row(2), 'incremental', async cursor =>
        cursor === 0 ? [4, 5, 6].map(row) : [1, 2, 3, 4].map(row), active)
    assert.deepEqual(rows.map(r => r.message_id).sort(), [3, 4, 5, 6])
})

test('a chat switch discards the response and stops pagination', async () => {
    let current = true
    const rows = await readRecoveryHistory(row(1), 'full', async () => {
        current = false
        return [row(3)]
    }, () => current)
    assert.deepEqual(rows, [])
})

test('a server ignoring the cursor cannot cause an infinite history loop', async () => {
    let requests = 0
    const rows = await readRecoveryHistory(row(1), 'full', async () => {
        requests++
        return [row(40), row(41)]
    }, active)
    assert.equal(requests, 2)
    assert.equal(rows.length, 2)
})

test('late history before an already counted live event adds only missing IDs', () => {
    assert.equal(countAppendedMessages(['1', '2', '5'], ['0', '1', '2', '3', '4', '5'], 1), 2)
    assert.equal(countAppendedMessages(['1', '2', '5'], ['0', '1', '2', '5'], 1), 0)
})
