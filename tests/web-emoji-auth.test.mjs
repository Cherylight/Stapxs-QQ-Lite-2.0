import assert from 'node:assert/strict'
import test from 'node:test'
import {
    listWebEmojis, parseWebEmojiFolder, webEmojiSession, WebEmojiAuthError,
} from '../src/renderer/src/function/utils/webEmojiFolder.ts'

const login = { username: '用户', password: '示例:密码' }
const folder = parseWebEmojiFolder('https://example.test/stickers')
const url = folder.href + 'a.png'
const authorization = 'Basic ' + Buffer.from('用户:示例:密码').toString('base64')

test('DAV credentials are sent as explicit UTF-8 Basic auth without browser credentials', async t => {
    assert.equal(parseWebEmojiFolder('https://name:pw@example.test/'), undefined)
    const fetch = t.mock.method(globalThis, 'fetch', async (address, options) => {
        assert.equal(String(address), folder.href)
        assert.equal(options.headers.get('Authorization'), authorization)
        assert.equal(options.headers.get('Depth'), '1')
        assert.equal(options.credentials, 'omit')
        assert.equal(options.redirect, 'error')
        return new Response(null, { status: 401 })
    })
    await assert.rejects(listWebEmojis(folder, new AbortController().signal, login), WebEmojiAuthError)
    assert.equal(fetch.mock.callCount(), 1)
})

test('public listings omit authorization on DAV and HTTP fallback', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async (_, options) => {
        assert.equal(options.headers.has('Authorization'), false)
        assert.equal(options.credentials, 'omit')
        return new Response(null, { status: options.method === 'PROPFIND' ? 405 : 403 })
    })
    await assert.rejects(listWebEmojis(folder, new AbortController().signal), WebEmojiAuthError)
    assert.equal(fetch.mock.callCount(), 2)
})

test('image session only authenticates listed files and rejects expired credentials', async t => {
    const session = webEmojiSession([{ url }], login)
    const fetch = t.mock.method(globalThis, 'fetch', async (address, options) => {
        assert.equal(address, url)
        assert.equal(options.headers.get('Authorization'), authorization)
        assert.equal(options.redirect, 'error')
        assert.equal(options.credentials, 'omit')
        return new Response(null, { status: 401 })
    })
    await assert.rejects(session.read('https://other.test/a.png'))
    await assert.rejects(session.read(url), WebEmojiAuthError)
    session.dispose()
    await assert.rejects(session.read(url))
    assert.equal(fetch.mock.callCount(), 1)
})

test('a stalled thumbnail times out, and folder replacement cancels pending reads', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const session = webEmojiSession([{ url }], login)
    const fetch = t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
    }))
    const pending = Promise.allSettled([session.read(url), session.read(url)])
    t.mock.timers.tick(15000)
    assert.deepEqual((await pending).map(r => r.reason.name), ['AbortError', 'AbortError'])
    assert.equal(fetch.mock.callCount(), 1)
    const retry = session.read(url)
    session.dispose()
    await assert.rejects(retry, { name: 'AbortError' })
    assert.equal(fetch.mock.callCount(), 2)
})
