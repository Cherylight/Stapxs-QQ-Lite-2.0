import assert from 'node:assert/strict'
import test from 'node:test'
import { fillHistoryWindow, historyPageParams, olderHistoryCount, normalHistoryCount, selectHistoryWindow } from '../src/renderer/src/function/utils/emptyHistory.ts'
import { AntiRecallCache } from '../src/renderer/src/function/utils/antiRecall.ts'
import { createPokeCache, withPagePokes } from '../src/renderer/src/function/utils/pokeUtil.ts'

const message = time => ({
    time, message_id: time, post_type: 'message', group_id: 9, message_type: 'group',
    message: [{ type: 'text', text: String(time) }],
})
const range = n => Array.from({ length: n }, (_, i) => message(i + 1))
const active = () => true

test('a capped NapCat page of recalls is traversed by inclusive cursor until 20 ordinary messages remain', async () => {
    const rows = range(280).map(row => row.time <= 30 ? row : { ...row, message: [] })
    const calls = []
    const page = await fillHistoryWindow(rows.slice(-20), 20, async (count, cursor) => {
        calls.push(cursor)
        return rows.slice(0, Number(cursor)).slice(-Math.min(count, 40))
    }, active, true)
    assert.equal(calls[0], '261')
    assert.equal(normalHistoryCount(page), 20)
    assert.equal(page[0].time, 11)
    assert.equal(new Set(page.map(m => m.message_id)).size, page.length)
    assert.equal(page.length, 270)
})

test('partly recalled local pages refill and only ordinary records determine the cutoff', async () => {
    const rows = range(60).map(row => row.time % 2 ? row : { ...row, revoked: true })
    const page = await fillHistoryWindow(rows.slice(-20), 20, async n => rows.slice(-n), active)
    assert.equal(normalHistoryCount(page), 20)
    assert.equal(page[0].time, 21)
    assert.equal(page.at(-1).time, 60)
    const notice = { post_type: 'notice', time: 21, notice_type: 'notify' }
    assert.deepEqual(selectHistoryWindow([message(10), notice, message(21)], 1), [notice, message(21)])
})

test('short windows exclude older cached recalls and pokes, even with no ordinary anchor', () => {
    const cache = new AntiRecallCache()
    const pokes = createPokeCache()
    const chat = { type: 'group', id: 9 }
    for (const time of [10, 20, 30]) {
        cache.captureRecall(7, { group_id: 9, message_id: time, notice_type: 'group_recall', time }, message(time))
        pokes.remember(7, { group_id: 9, user_id: 8, target_id: 7, time })
    }
    const pageStart = pokes.sequence()
    const restore = rows => cache.restoreRecalledInHistory(7, 'group', 9, rows, { isLatestPage: true })
    assert.deepEqual(restore([]), [])
    const normal = { ...message(20), message_id: 99 }
    const rows = restore([normal])
    assert.deepEqual(rows.map(row => row.time), [20, 20, 30])
    const show = (items, start) => withPagePokes(items, pokes.get(7, chat), 7, chat, {}, start, pageStart)
    assert.deepEqual(show(rows, 20).map(row => row.time), [20, 20, 20, 30, 30])
    assert.deepEqual(show([], NaN), [])
    pokes.remember(7, { group_id: 9, user_id: 8, target_id: 7, time: 40 })
    assert.deepEqual(show([], NaN).map(row => row.time), [40])
})

test('duplicate pages stop, stale responses are discarded, and full ordinary pages need no extra request', async () => {
    const rows = range(20).map(row => ({ ...row, revoked: true }))
    let calls = 0
    assert.deepEqual(await fillHistoryWindow(rows, 20, async () => {
        calls++
        return rows
    }, active, true), [])
    assert.equal(calls, 1)
    let current = true
    assert.equal(await fillHistoryWindow(rows, 20, async () => {
        current = false
        return range(40)
    }, () => current), undefined)
    assert.deepEqual(await fillHistoryWindow(range(3), 20, () => assert.fail(), active), range(3))
    assert.deepEqual(await fillHistoryWindow(range(20), 20, () => assert.fail(), active), range(20))
})

test('natural NapCat pagination moves backward beyond the latest 100 raw rows including recalls', async () => {
    const backend = 'NapCat.Onebot'
    const rows = range(300).map(row => row.time % 25 ? row : { ...row, message: [] })
    const load = async (count, id) => {
        const params = historyPageParams(backend, id ?? 0, count)
        // Without a cursor NapCat can only return the most recent 100 rows.
        if (!params.message_seq) return rows.slice(-Math.min(count, 100))
        const index = rows.findIndex(row => String(row.message_id) === params.message_seq)
        assert.ok(index >= 0)
        return params.reverse_order
            ? rows.slice(Math.max(0, index + 1 - count), index + 1)
            : rows.slice(index, index + count)
    }
    const visible = await fillHistoryWindow(await load(20), 20, load, active, true)
    for (let page = 1; page <= 10; page++) {
        const anchor = visible[0].message_id
        const size = olderHistoryCount(backend, true, normalHistoryCount(visible))
        assert.equal(size, 21)
        const older = await fillHistoryWindow(await load(size, anchor), size, load, active, true)
        assert.equal(older.at(-1).message_id, anchor)
        visible.unshift(...older.slice(0, -1))
        assert.equal(normalHistoryCount(visible), (page + 1) * 20)
        assert.ok(visible[0].message_id < anchor)
    }
    assert.deepEqual(visible, rows.slice(-visible.length))
})

test('non-NapCat history keeps its own pagination mode and initial requests have no cursor', () => {
    assert.deepEqual(historyPageParams('NapCat.Onebot', 0, 20), { message_id: 0, count: 20 })
    assert.deepEqual(historyPageParams('SnowLuma', 42, 20), { message_id: 42, count: 20 })
    assert.equal(olderHistoryCount('SnowLuma', false, 120), 20)
    assert.equal(olderHistoryCount('full', true, 120), 140)
})
