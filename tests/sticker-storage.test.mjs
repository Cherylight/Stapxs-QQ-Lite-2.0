import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia } from 'pinia'
import 'fake-indexeddb/auto'
import { resolveObjectURL } from 'node:buffer'
import { StickerDisk, readRoaming, resetStickerCache, stickerDisk } from '../src/renderer/src/function/utils/stickerCache.ts'
import { StickerImages, useStickerStore } from '../src/renderer/src/state/sticker.ts'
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

const folder = 'https://example.test/dav/'
const item = name => ({ name, url: folder + name, version: '1' })
const a = item('a.png'), b = item('b.png')
const login = { username: 'my-user', password: 'secret' }
const open = (items, account = 'A') => webEmojiSession(items, login, true, account, folder)
const image = text => new Blob([text], { type: 'image/png' })

test.beforeEach(() => resetStickerCache())

test('roaming restores the same window before network validation and avoids unchanged writes', async t => {
    const { storage } = browser(t)
    const store = () => useStickerStore(createPinia())
    const urls = Array.from({ length: 90 }, (_, i) => 'https://example.test/' + i)
    const first = store()
    const page = async count => urls.slice(0, count)
    await first.loadRoaming(page, true, 'A')
    await first.loadRoaming(page, true, 'A')
    const next = store()
    const put = t.mock.method(IDBObjectStore.prototype, 'put')
    await next.loadRoaming(async count => {
        assert.equal(count, 96)
        assert.deepEqual(next.stickerCache, urls)
        return page(count)
    }, true, 'A')
    const restored = next.stickerCache
    await next.loadRoaming(page, true, 'A', true)
    assert.equal(next.stickerCache, restored)
    assert.equal(put.mock.callCount(), 0)
    assert.equal(await readRoaming('B'), undefined)
    await store().loadRoaming(async () => urls.toReversed(), true, 'A')
    assert.deepEqual(await readRoaming('A'), urls.toReversed())
    assert.equal(storage.writes, 0)
})

test('WebDAV reuses blobs, revalidates versions, isolates accounts and revokes previews', async t => {
    const { storage } = browser(t)
    let requests = 0
    t.mock.method(globalThis, 'fetch', async () => new Response(image(String(++requests))))
    const first = open([a, b])
    const original = await first.read(a.url)
    assert.match(original, /^blob:/)
    assert.equal(first.preview(a.url), original)
    assert.equal(await first.base64(a.url), btoa('1'))
    await first.read(b.url)
    first.dispose()
    assert.equal(resolveObjectURL(original), undefined)
    const again = open([a, b])
    assert.equal(await again.base64(a.url), btoa('1'))
    assert.equal(requests, 2)
    again.dispose()
    const changed = open([{ ...a, version: '2' }, b])
    assert.equal(await changed.base64(a.url), btoa('3'))
    await changed.read(b.url)
    assert.equal(requests, 3)
    changed.dispose()
    await open([a]).read(a.url)
    assert.equal(requests, 4)
    await open([a, b]).read(b.url)
    assert.equal(requests, 5)
    await open([a], 'B').read(a.url)
    assert.equal(requests, 6)
    await clearWebEmojiCache('A')
    await open([a], 'B').read(a.url)
    assert.equal(requests, 6)
    await open([a]).read(a.url)
    assert.equal(requests, 7)
    assert.equal(storage.writes, 0)
})

test('legacy data survives failure and is deleted only after a committed migration', async t => {
    const { values } = browser(t)
    const listKey = 'ssqq:stickers:v1:A'
    values.set(listKey, JSON.stringify([a.url]))
    const identity = JSON.stringify([folder, login.username, a.url, a.version])
    const version = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity))).toString('base64')
    const raw = version + ':data:image/png;base64,' + btoa('legacy')
    const key = 'ssqq:web-sticker:v1:A:a.png:' + raw.length
    values.set(key, raw)
    const put = t.mock.method(IDBObjectStore.prototype, 'put', () => { throw new DOMException('full', 'QuotaExceededError') })
    assert.deepEqual(await readRoaming('A'), [a.url])
    assert.equal(values.has(listKey), true)
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(image('live')))
    const live = open([a])
    assert.equal(await live.base64(a.url), btoa('live'))
    assert.equal(await live.base64(a.url), btoa('live'))
    assert.equal(values.has(key), true)
    live.dispose()
    put.mock.restore()
    assert.deepEqual(await readRoaming('A'), [a.url])
    const migrated = open([a])
    assert.equal(await migrated.base64(a.url), btoa('legacy'))
    assert.equal(fetch.mock.callCount(), 1)
    assert.equal(values.size, 0)
    await resetStickerCache()
    assert.equal(await readRoaming('A'), undefined)
    await open([a]).read(a.url)
    assert.equal(fetch.mock.callCount(), 2)
})

test('LRU uses actual blob sizes, including replacements, with one quota retry', async t => {
    const disk = new StickerDisk(6)
    let stamp = 0
    t.mock.method(Date, 'now', () => ++stamp)
    const x = ['X', 'x'], y = ['Y', 'y'], z = ['Z', 'z']
    await disk.save(x, '1', image('abc'))
    await disk.save(y, '1', image('def'))
    await disk.read(x, '1')
    await disk.save(z, '1', image('gh'))
    assert.equal(await disk.read(y, '1'), undefined)
    assert.equal((await disk.read(x, '1')).size, 3)
    await disk.save(x, '2', image('abcd'))
    assert.equal((await disk.read(z, '1')).size, 2)
    const put = t.mock.method(IDBObjectStore.prototype, 'put')
    put.mock.mockImplementationOnce(() => { throw new DOMException('full', 'QuotaExceededError') })
    assert.equal(await disk.save(y, '1', image('i')), true)
    assert.equal((await disk.read(y, '1')).size, 1)
    assert.equal(await stickerDisk.save(x, 'large', new Blob([new Uint8Array(16 * 1024 * 1024 + 1)])), false)
})

test('roaming thumbnail uses IndexedDB across stores and falls back to native URLs on CORS errors', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(image('png')))
    const first = new StickerImages('A')
    const url = await first.thumbnail(a.url)
    assert.match(url, /^blob:/)
    assert.equal(resolveObjectURL(url).size, 3)
    first.dispose()
    assert.equal(resolveObjectURL(url), undefined)
    const again = new StickerImages('A')
    assert.match(await again.thumbnail(a.url), /^blob:/)
    assert.equal(fetch.mock.callCount(), 1)
    fetch.mock.mockImplementation(async () => { throw Error('CORS') })
    assert.equal(await again.thumbnail(b.url), b.url)
    again.dispose()
})

test('a refresh cancels removed downloads and revokes only deleted object URLs', async t => {
    browser(t)
    const store = useStickerStore(createPinia())
    await store.loadRoaming(async () => [a.url, b.url], false, 'A')
    const images = store.roamingImages
    const started = Promise.withResolvers()
    const delayed = Promise.withResolvers()
    t.mock.method(globalThis, 'fetch', async url => {
        if (url === a.url) return new Response(image('a'))
        started.resolve()
        return delayed.promise
    })
    const src = await images.thumbnail(a.url)
    const pending = images.thumbnail(b.url)
    await started.promise
    await store.loadRoaming(async () => [a.url], false, 'A', true)
    delayed.resolve(new Response(image('b')))
    assert.equal(await pending, b.url)
    assert.equal(await stickerDisk.read(['A', b.url], ''), undefined)
    assert.equal(images.preview(a.url), src)
    await store.loadRoaming(async () => [], false, 'A', true)
    assert.equal(resolveObjectURL(src), undefined)
    assert.equal(await stickerDisk.read(['A', a.url], ''), undefined)
})
