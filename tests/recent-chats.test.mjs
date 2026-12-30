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
