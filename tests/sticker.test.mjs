import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia } from 'pinia'
import { useStickerStore } from '../src/renderer/src/state/sticker.ts'

const items = Array.from({ length: 103 }, (_, i) => ({
    name: String(i), path: String(i), url: 'file:///' + i,
}))

test('local stickers use the same 48-item pages and survive remounts', async () => {
    const page = createPinia()
    const store = useStickerStore(page)
    store.setFolder('A', items)
    assert.equal(store.visibleLocalEmojis.length, 48)
    store.showMoreLocal()
    const reopened = useStickerStore(page)
    assert.equal(reopened.visibleLocalEmojis.length, 96)
    reopened.showMoreLocal()
    reopened.showMoreLocal()
    assert.deepEqual(reopened.visibleLocalEmojis, items)
    const previous = reopened.localImages
    reopened.setFolder('B', items)
    assert.notEqual(previous, reopened.localImages)
    assert.equal(reopened.visibleLocalEmojis.length, 48)
    reopened.setFolder()
    assert.deepEqual(reopened.visibleLocalEmojis, [])
})

test('roaming pages are cumulative, deduplicated in flight and stop after a short page', async () => {
    const store = useStickerStore(createPinia())
    const counts = []
    const load = () => store.loadRoaming(async count => {
        counts.push(count)
        return items.slice(0, count).map(item => item.url)
    }, true)
    await Promise.all([load(), load()])
    await load()
    await load()
    await load()
    assert.deepEqual(counts, [48, 96, 144])
    assert.deepEqual(store.stickerCache, items.map(item => item.url))
})

test('refresh rejects stale results and a failed request is retryable', async () => {
    const store = useStickerStore(createPinia())
    const stale = store.loadRoaming(async () => ['old'], false)
    store.clearRoaming()
    await stale
    assert.equal(store.stickerCache, undefined)
    await assert.rejects(store.loadRoaming(async () => { throw Error('offline') }, true))
    await store.loadRoaming(async () => ['current'], false)
    assert.deepEqual(store.stickerCache, ['current'])
    assert.equal(store.roamingComplete, true)
})

test('only loaded thumbnails are retained and a refresh releases them', () => {
    const store = useStickerStore(createPinia())
    const image = { complete: true, naturalWidth: 60, remove() { this.detached = true } }
    store.localImages.release('a', image)
    assert.equal(image.detached, true)
    assert.equal(store.localImages.take('a'), image)
    assert.equal(store.localImages.take('a'), undefined)
    store.localImages.release('b', { ...image, naturalWidth: 0 })
    assert.equal(store.localImages.take('b'), undefined)
    store.localImages.release('a', image)
    store.setFolder('new')
    assert.equal(store.localImages.take('a'), undefined)
})
