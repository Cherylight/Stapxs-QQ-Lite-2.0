import assert from 'node:assert/strict'
import test from 'node:test'
import { orderResponses, rankEmojis, recordEmoji } from '../src/renderer/src/function/utils/recentEmoji.ts'

test('disabled tracking leaves history and default response order intact', () => {
    const history = [7, 0]
    assert.deepEqual(recordEmoji(history, 9, 'none'), [7, 0])
    assert.deepEqual(orderResponses([0, 7, 9], rankEmojis(history, 'none')), [0, 7, 9])
})

test('order mode promotes once, retaining all responses beyond the panel limit', () => {
    const catalog = Array.from({ length: 48 }, (_, i) => i)
    const history = [17, 17, ...catalog]
    const ranked = recordEmoji(history, 47, 'order', catalog.length)
    assert.deepEqual(ranked.slice(0, 5), [47, 17, 0, 1, 2])
    assert.equal(ranked.length, 48)
    assert.equal(recordEmoji(history, 47, 'order').length, 30)
    assert.deepEqual(orderResponses(catalog, [47, 99, 47, 0]), [47, ...catalog.slice(0, 47)])
})

for (const limit of [100, 500]) {
    test('frequency over last ' + limit + ' uses breaks ties by recency', () => {
        const mode = limit + 'times'
        const history = [0, 7, 7, 0, ...Array(limit - 4).fill(8), 7]
        assert.deepEqual(rankEmojis(history, mode), [8, 0, 7])
        const updated = recordEmoji(history, 7, mode)
        assert.equal(updated.length, limit)
        assert.deepEqual(rankEmojis(updated, mode), [8, 7, 0])
        assert.deepEqual(orderResponses([0, 1, 2, 7, 8], rankEmojis(updated, mode)), [8, 7, 0, 1, 2])
    })
}
