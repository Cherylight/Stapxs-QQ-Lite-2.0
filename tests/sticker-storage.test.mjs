import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia } from 'pinia'
import { useStickerStore } from '../src/renderer/src/state/sticker.ts'
import { clearWebEmojiCache, webEmojiSession } from '../src/renderer/src/function/utils/webEmojiFolder.ts'

function browser(t) {
    const values = new Map()
    const storage = {
        writes: 0,
        get length() { return values.size },
        key: index => [...values.keys()][index],
        getItem: key => values.get(key) ?? null,
        removeItem: key => values.delete(key),
        setItem(key, value) { this.writes++; values.set(key, value) },
    }
    for (const [key, value] of Object.entries({
        localStorage: storage,
        FileReader: class {
            readAsDataURL(blob) {
                blob.text().then(text => {
                    this.result = 'data:image/png;base64,' + btoa(text)
                    this.onload()
                })
            }
        },
    })) {
        const original = Object.getOwnPropertyDescriptor(globalThis, key)
        Object.defineProperty(globalThis, key, { value, configurable: true })
        t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key])
    }
    return { storage, values }
}

test('roaming restores before the API resolves and revalidates the same page without rewriting', async t => {
    const { storage } = browser(t)
    const store = () => useStickerStore(createPinia())
    const urls = Array.from({ length: 90 }, (_, i) => 'https://example.test/' + i)
    const first = store()
    const page = async count => urls.slice(0, count)
    await first.loadRoaming(page, true, 'A')
    await first.loadRoaming(page, true, 'A')
    const next = store()
    const pending = next.loadRoaming(async count => {
        assert.equal(count, 96)
        return page(count)
    }, true, 'A')
    assert.deepEqual(next.stickerCache, urls)
    const restored = next.stickerCache
    await pending
    await next.loadRoaming(page, true, 'A', true)
    assert.equal(next.stickerCache, restored)
    assert.equal(storage.writes, 2)
    const other = store()
    const change = other.loadRoaming(page, true, 'B')
    assert.equal(other.stickerCache, undefined)
    await change
    await store().loadRoaming(async () => urls.toReversed(), true, 'A')
    assert.equal(storage.writes, 4)
})

test('WebDAV reads only changed images, isolates accounts, prunes deleted files and skips credentials', async t => {
    const { storage, values } = browser(t)
    const folder = 'https://example.test/dav/'
    const item = name => ({ name, url: folder + name, version: '1' })
    const a = item('a.png'), b = item('b.png')
    const open = (items, account = 'A') => webEmojiSession(items,
        { username: 'my-user', password: 'secret' }, true, account, folder)
    let requests = 0
    t.mock.method(globalThis, 'fetch', async () => new Response(String(++requests), { headers: { 'Content-Type': 'image/png' } }))
    const first = open([a, b])
    const original = await first.read(a.url)
    await first.read(b.url)
    first.dispose()
    const again = open([a, b])
    assert.equal(await again.read(a.url), original)
    assert.equal(storage.writes, 2)
    assert.equal(requests, 2)
    assert.doesNotMatch(JSON.stringify([...values]), /my-user|secret/)
    const changed = open([{ ...a, version: '2' }, b])
    assert.notEqual(await changed.read(a.url), original)
    await changed.read(b.url)
    assert.equal(requests, 3)
    open([a])
    assert.equal(values.size, 1)
    await open([a], 'B').read(a.url)
    assert.equal(requests, 4)
    clearWebEmojiCache('A')
    assert.equal(values.size, 1)
    clearWebEmojiCache('B')
    assert.equal(values.size, 0)
})

test('quota failures keep the live list and image session usable', async t => {
    const { storage } = browser(t)
    storage.setItem = () => { throw Error('quota') }
    const url = 'https://example.test/a.png'
    const store = useStickerStore(createPinia())
    await store.loadRoaming(async () => [url], false, 'A')
    assert.deepEqual(store.stickerCache, [url])
    const session = webEmojiSession([{ name: 'a.png', url }], undefined, false, 'A', 'https://example.test/')
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(new Blob(['a'], { type: 'image/png' })))
    assert.equal(await session.read(url), await session.read(url))
    assert.equal(fetch.mock.callCount(), 1)
})
