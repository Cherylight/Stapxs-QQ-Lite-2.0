import assert from 'node:assert/strict'
import test from 'node:test'
import { observeHistoryReactions } from '../src/renderer/src/function/utils/reactionHistory.ts'
import { parseReactionCounts } from '../src/renderer/src/function/utils/reactions.ts'

const msg = { message_id: -21, group_id: 12 }
const snapshot = { ...msg, emoji_likes_list: [{ emoji_id: '66', likes_cnt: '4' }] }
const parse = likes => [...parseReactionCounts(likes).values()]

test('history with counts or an explicit empty array needs no request', () => {
    for (const likes of [snapshot.emoji_likes_list, []]) {
        let result
        observeHistoryReactions({}, { ...msg, emoji_likes_list: likes }, () => true,
            assert.fail, parse, rows => { result = rows })
        assert.deepEqual(result, likes.length ? [{ id: 66, count: 4, mine: false }] : [])
    }
})

test('history probes skip rapid scrolling, cancel queued rows and reject stale snapshots', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const previous = globalThis.IntersectionObserver
    t.after(() => { globalThis.IntersectionObserver = previous })
    globalThis.IntersectionObserver = class {
        constructor(callback) { this.callback = callback }
        observe(element) { element.show = isIntersecting => this.callback([{ isIntersecting }]) }
        disconnect() {}
    }
    let calls = 0
    const results = []
    function track(data = snapshot) {
        const row = { active: true }
        row.stop = observeHistoryReactions(row, msg, () => row.active,
            async () => { calls++; return data }, parse, rows => results.push(rows))
        row.show(true)
        return row
    }
    const fast = track()
    t.mock.timers.tick(300)
    fast.show(false)
    const first = track()
    const skipped = track()
    const visible = track()
    const wrong = track({ ...snapshot, group_id: 999 })
    const disposed = track()
    t.mock.timers.tick(349)
    assert.equal(calls, 0)
    t.mock.timers.tick(1)
    assert.equal(calls, 1)
    first.active = false
    skipped.show(false)
    disposed.stop()
    await Promise.resolve()
    await Promise.resolve()
    assert.deepEqual(results, [])
    t.mock.timers.tick(199)
    assert.equal(calls, 1)
    t.mock.timers.tick(1)
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(calls, 2)
    assert.deepEqual(results, [[{ id: 66, count: 4, mine: false }]])
    t.mock.timers.tick(200)
    await Promise.resolve()
    await Promise.resolve()
    t.mock.timers.tick(200)
    assert.equal(calls, 3)
    assert.equal(results.length, 1)
    for (const row of [fast, first, skipped, visible, wrong]) row.stop()
})
