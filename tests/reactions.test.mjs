import assert from 'node:assert/strict'
import test from 'node:test'
import { nextTick, shallowReactive, watchEffect } from 'vue'
import { createReactionCache } from '../src/renderer/src/function/utils/reactions.ts'

const event = { group_id: 12, message_id: -345, user_id: 42, self_id: 7, is_add: true }
const likes = (emoji_id, count) => [{ emoji_id, count }]
const read = cache => cache.get('7', '12', '-345')

test('reaction updates are reactive and scoped to the account, group, message and page', async () => {
    const cache = createReactionCache(shallowReactive(new Map()))
    const states = []
    const stop = watchEffect(() => states.push(read(cache).map(item => item.count)))
    cache.remember(7, { ...event, likes: likes('0', 2) })
    await nextTick()
    cache.remember(7, { ...event, likes: likes(128077, '3') })
    await nextTick()
    cache.remember(7, { ...event, likes: likes(0, 1), is_add: false })
    await nextTick()
    cache.remember(7, { ...event, likes: likes(0, 0), is_add: false })
    await nextTick()
    stop()
    assert.deepEqual(states, [[], [2], [2, 3], [1, 3], [3]])
    assert.deepEqual(cache.get(7, 13, -345), [])
    assert.deepEqual(cache.get(8, 12, -345), [])
    assert.deepEqual(cache.get(7, 12, 345), [])
    assert.deepEqual(read(createReactionCache()), [])
    assert.deepEqual(read(cache), [{ id: 128077, count: 3, mine: false }])
})

test('success callback and self notice in either order count once and cancellation clears mine', () => {
    const ack = { ...event, user_id: '7', likes: likes(5) }
    const notify = { ...ack, likes: likes('5', 2) }
    for (const steps of [[ack, notify], [notify, ack]]) {
        const cache = createReactionCache()
        cache.remember(7, { ...event, likes: likes(5, 1) })
        for (const step of steps) cache.remember(7, step)
        assert.deepEqual(read(cache), [{ id: 5, count: 2, mine: true }])
        cache.remember(7, { ...notify, is_add: false, likes: likes(5, 1) })
        assert.deepEqual(read(cache), [{ id: 5, count: 1, mine: false }])
    }
})

test('bad ids and foreign accounts are ignored, oldest messages expire', () => {
    const cache = createReactionCache(new Map(), 2)
    cache.remember(7, { ...event, likes: likes(1114112, 2) })
    cache.remember(7, { ...event, self_id: 8, likes: likes(5, 2) })
    assert.deepEqual(read(cache), [])
    for (const message_id of [-345, 1, 2]) cache.remember(7, { ...event, message_id, likes: likes(5, 2) })
    assert.deepEqual(read(cache), [])
})

test('get_msg totals merge with the self marker and a stale reply cannot overwrite a cancellation', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const cache = createReactionCache()
    const state = { ...event, emoji_likes_list: [{ emoji_id: '5', likes_cnt: '3' }, { emoji_id: '128077', likes_cnt: 2 }] }
    const notify = { ...event, user_id: 7, likes: likes(5) }
    cache.remember(7, notify, async () => state)
    cache.remember(7, { ...notify, likes: likes(5) })
    t.mock.timers.tick(400)
    await Promise.resolve()
    assert.deepEqual(read(cache), [{ id: 5, count: 3, mine: true }, { id: 128077, count: 2, mine: false }])
    cache.remember(7, notify, async () => state)
    t.mock.timers.tick(400)
    cache.remember(7, { ...notify, is_add: false, likes: likes(5, 0) })
    await Promise.resolve()
    assert.deepEqual(read(cache), [{ id: 128077, count: 2, mine: false }])
})

test('history restores counts once and a click plus self notice adds only one', () => {
    const cache = createReactionCache(new Map(), 2)
    const rows = [{ id: 66, count: 4, mine: false }]
    cache.restore(7, 12, -345, rows)
    assert.equal(cache.has('7', '12', '-345'), true)
    cache.remember(7, { ...event, user_id: 7, likes: [{ emoji_id: 66 }] })
    assert.deepEqual(read(cache), [{ id: 66, count: 5, mine: true }])
    cache.remember(7, { ...event, user_id: '7', likes: likes('66', 5) })
    cache.restore(7, 12, -345, rows)
    assert.deepEqual(read(cache), [{ id: 66, count: 5, mine: true }])
    cache.restore(7, 12, 10, [])
    cache.restore(7, 13, 10, rows)
    assert.equal(cache.has(7, 12, -345), true)
    cache.restore(7, 13, 11, rows)
    assert.equal(cache.has(7, 12, -345), false)
})

for (const [before, after] of [[1, 2], [2, 1]]) {
    test(`cached count survives a stale snapshot after ${before} -> ${after}`, async t => {
        t.mock.timers.enable({ apis: ['setTimeout'] })
        const cache = createReactionCache()
        cache.remember(7, { ...event, likes: likes(5, before) })
        cache.remember(7, {
            ...event, is_add: after > before, likes: likes(5, after),
        }, async () => ({ ...event, emoji_likes_list: [{ emoji_id: 5, likes_cnt: before }] }))
        t.mock.timers.tick(400)
        await Promise.resolve()
        assert.deepEqual(read(cache), [{ id: 5, count: after, mine: false }])
    })
}

test('a cancellation and its self notice subtract once in either order', () => {
    for (const ackFirst of [true, false]) {
        for (const total of [1, 3]) {
            const cache = createReactionCache()
            const notice = { ...event, user_id: 7 }
            cache.remember(7, { ...notice, likes: [{ emoji_id: 66, count: total }] })
            const ack = { ...notice, is_add: false, likes: [{ emoji_id: 66 }] }
            const update = { ...ack, likes: [{ emoji_id: 66, count: total - 1 }] }
            for (const event of ackFirst ? [ack, update] : [update, ack]) cache.remember(7, event)
            assert.deepEqual(read(cache), total === 1 ? [] : [{ id: 66, count: total - 1, mine: false }])
        }
    }
})
