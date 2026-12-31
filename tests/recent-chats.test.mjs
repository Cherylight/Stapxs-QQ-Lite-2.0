import assert from 'node:assert/strict'
import test from 'node:test'
import { preserveTrailingLiveMessages } from '../src/renderer/src/function/utils/chatScrollAnchor.ts'
import { getStableMessageKey, hasConfirmedOptimisticMessage } from '../src/renderer/src/function/utils/imageTransition.ts'
import { createRecentChats } from '../src/renderer/src/function/utils/recentChats.ts'

const a = { type: 'group', id: 1 }
const b = { type: 'user', id: 1 }
const c = { type: 'group', id: 2 }
const row = message_id => ({ message_id, time: message_id })
const compare = (x, y) => x.time - y.time

test('home receives ordered pushes only for visited chats, deduplicates and bounds the tail', () => {
    const cache = createRecentChats(3)
    cache.open(7, a)
    cache.leave([row(1), row(2), { fake_msg: true }])
    for (const id of [4, 3, 3, 1]) cache.append(7, a, row(id), compare)
    cache.append(7, b, row(10), compare)
    cache.append(8, a, row(11), compare)
    assert.equal(cache.background(7, b), undefined)
    assert.equal(cache.background(8, a), undefined)
    assert.deepEqual(cache.open('7', a), [2, 3, 4].map(row))
    assert.equal(cache.background(7, a), undefined)
})

test('only visits affect recency, with distinct group, private and temporary sessions', () => {
    const cache = createRecentChats(20)
    cache.open(7, a)
    cache.leave([row(1)])
    cache.open(7, b)
    cache.leave([row(2)])
    cache.append(7, a, row(3), compare)
    cache.open(7, c)
    assert.equal(cache.background(7, a), undefined)
    assert.equal(cache.background(7, { ...b, temp: 3 }), undefined)
    cache.leave([row(4)])
    cache.background(7, b)[0] = { revoked: true }
    assert.deepEqual(cache.open(7, b), [{ revoked: true }])
    cache.clear()
    cache.leave([row(5)])
    assert.deepEqual(cache.open(7, b), [])
    assert.deepEqual(cache.open(7, c), [])
})

test('A → B → A keeps sent bubble keys when the server refreshes cached rows', () => {
    const cache = createRecentChats(20)
    cache.open(7, a)
    cache.leave([
        { ...row(1), fake_message_id: 'uuid-a', message: ['cached'] },
        { ...row(2), fake_message_id: 'uuid-b', message: ['cached'] },
        { ...row(3), fake_message_id: 'pending', fake_msg: true },
    ])
    cache.open(7, b)
    cache.leave([{ ...row(1), fake_message_id: 'other-chat' }])
    const restored = cache.open(7, a)
    const history = [
        { ...row('1'), message: ['server'] },
        { ...row(2), message: ['server'] },
    ]
    const refreshed = preserveTrailingLiveMessages([...restored, row(4)], history)
    assert.deepEqual(refreshed.map(getStableMessageKey), ['uuid-a', 'uuid-b', '4'])
    assert.deepEqual(refreshed[0].message, ['server'])
    assert.equal(hasConfirmedOptimisticMessage(refreshed, 1), true)
    assert.equal(history[0].fake_message_id, undefined)
    assert.deepEqual(preserveTrailingLiveMessages(refreshed, history).map(getStableMessageKey),
        ['uuid-a', 'uuid-b', '4'])
})
