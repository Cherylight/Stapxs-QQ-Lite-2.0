import assert from 'node:assert/strict'
import test from 'node:test'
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
