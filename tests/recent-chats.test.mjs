import assert from 'node:assert/strict'
import test from 'node:test'
import { preserveTrailingLiveMessages } from '../src/renderer/src/function/utils/chatScrollAnchor.ts'
import {
    getSegmentRenderKey,
    getStableMessageKey,
    hasConfirmedOptimisticMessage,
    reconcileOptimisticWithExisting,
} from '../src/renderer/src/function/utils/imageTransition.ts'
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
    assert.deepEqual(cache.open('7', a), [2, 3, 4].map(row))
    assert.deepEqual(cache.open(7, b), [])
})

test('only visits affect recency, with distinct group, private and temporary sessions', () => {
    const cache = createRecentChats(20)
    cache.open(7, a)
    cache.leave([row(1)])
    cache.open(7, b)
    cache.leave([row(2)])
    cache.append(7, a, row(3), compare)
    cache.open(7, c)
    cache.leave([row(4)])
    assert.deepEqual(cache.open(7, b), [row(2)])
    cache.leave([row(2)])
    assert.deepEqual(cache.open(7, a), [])
    cache.clear()
    cache.leave([row(5)])
    assert.deepEqual(cache.open(7, b), [])
    assert.deepEqual(cache.open(7, c), [])
})

test('background recall removes the row immediately and rejects late pushes and history', () => {
    const cache = createRecentChats(20)
    cache.open(7, a)
    cache.leave([row(1), row(2)])
    cache.open(7, b)
    cache.revoke('7', a, '2')
    cache.revoke(7, a, 2)
    cache.append(7, a, row(2), compare)
    assert.deepEqual(cache.filterRecalled([row(2)]), [row(2)])
    cache.leave([row(2)])
    assert.deepEqual(cache.open(7, a), [row(1)])
    assert.deepEqual(cache.filterRecalled([row(2), row(3)]), [row(3)])
    assert.deepEqual(cache.open(7, b), [row(2)])
})

test('active recall and re-edit notices cannot leak into cached private messages', () => {
    const cache = createRecentChats(20)
    const temp = { ...b, temp: 3 }
    cache.open(7, temp)
    cache.revoke(7, b, 1)
    cache.revoke(8, b, 2)
    cache.leave([row(1), row(2), { ...row(3), originMsg: row(3) },
        { ...row(4), revoked: true }, { ...row(5), message: [] }])
    assert.deepEqual(cache.open(7, temp), [row(2)])
    cache.leave([row(2)])
    assert.deepEqual(cache.open(7, b), [])
    cache.clear()
    cache.open(7, temp)
    assert.deepEqual(cache.filterRecalled([row(1)]), [row(1)])
})

test('revocation without a subsequent push evicts the cached row and old ids expire with their page', () => {
    const cache = createRecentChats(20)
    cache.open(7, b)
    cache.leave([row(1), row(2)])
    cache.revoke(7, b, 1)
    assert.deepEqual(cache.open(7, b), [row(2)])
    cache.leave([row(2)])
    cache.open(7, a)
    cache.leave([])
    cache.open(7, c)
    cache.leave([])
    cache.open(7, b)
    assert.deepEqual(cache.filterRecalled([row(1)]), [row(1)])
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
    assert.deepEqual(restored.map(getStableMessageKey), ['uuid-a', 'uuid-b'])
    const history = [
        { ...row('1'), message: ['server'] },
        { ...row(2), message: ['server'] },
    ]
    const refreshed = preserveTrailingLiveMessages([...restored, row(4)], history)
    assert.deepEqual(refreshed.map(getStableMessageKey), ['uuid-a', 'uuid-b', '4'])
    assert.deepEqual(refreshed[0].message, ['server'])
    assert.equal(refreshed[0].fake_msg, undefined)
    assert.equal(history[0].fake_message_id, undefined)
    assert.deepEqual(preserveTrailingLiveMessages(refreshed, history).map(getStableMessageKey),
        ['uuid-a', 'uuid-b', '4'])
})

test('a self notification before sendMsgBack must not cache a temporary UUID as a real ID', () => {
    const cache = createRecentChats(20)
    cache.open(7, a)
    cache.leave([
        { ...row(1), fake_message_id: 'confirmed' },
        { message_id: 'uuid', fake_message_id: 'uuid', fake_msg: undefined },
        { ...row(2), fake_message_id: 'waiting-for-get-msg', fake_msg: false },
    ])
    assert.deepEqual(cache.open(7, a).map(getStableMessageKey), ['confirmed'])
})

test('history after sendMsgBack but before get_msg keeps the key and uses confirmed data', () => {
    const sent = { ...row(42), fake_message_id: 'uuid', fake_msg: false, revoke: true }
    const history = [{ ...row('42'), message: ['confirmed'] }]
    const refreshed = preserveTrailingLiveMessages([sent], history)
    assert.deepEqual(refreshed, [{ ...history[0], fake_message_id: 'uuid' }])
    assert.equal(getStableMessageKey(refreshed[0]), getStableMessageKey(sent))
})

test('history racing an image receipt keeps a single bubble and image slot across cache restore', () => {
    const cache = createRecentChats(20)
    cache.open(7, a)
    const pending = {
        message_id: 'uuid', fake_message_id: 'uuid', fake_msg: true,
        message: [{ type: 'image', url: 'data:image/png;base64,AAAA' }],
    }
    const history = { ...row(42), message: [{ type: 'image', url: 'https://example.org/a' }] }
    const rows = [row(1), history, pending]
    const key = getSegmentRenderKey(getStableMessageKey(pending), pending.message, 0)
    reconcileOptimisticWithExisting(rows, pending, '42')
    cache.leave(rows)
    cache.open(7, b)
    cache.leave([])
    const refreshed = preserveTrailingLiveMessages(cache.open(7, a), [
        row(1), { ...row('42'), message: [{ type: 'image', url: 'https://example.org/b' }] },
    ])
    assert.deepEqual(refreshed.map(getStableMessageKey), ['1', 'uuid'])
    assert.equal(hasConfirmedOptimisticMessage(refreshed, 42), true)
    assert.equal(getSegmentRenderKey(getStableMessageKey(refreshed[1]), refreshed[1].message, 0), key)
    assert.equal(refreshed[1].message[0].url, 'https://example.org/b')
})
