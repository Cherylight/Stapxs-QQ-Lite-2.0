import assert from 'node:assert/strict'
import test from 'node:test'
import { imageLimits, readChatImage } from '../src/renderer/src/function/utils/chatImage.ts'

const MiB = 1024 * 1024
const oversized = new Uint8Array(4 * MiB + 1)
const jpeg = new Blob([oversized], { type: 'image/jpeg' })

test('device limits account for both CPU and memory', () => {
    assert.equal(imageLimits({ hardwareConcurrency: 2 }).threshold, 3 * MiB)
    assert.equal(imageLimits({ deviceMemory: 4 }).pixels, 3000000)
    assert.equal(imageLimits({ hardwareConcurrency: 8, deviceMemory: 8 }).threshold, 4 * MiB)
})

test('oversized animations are never flattened by canvas', async () => {
    const png = oversized.slice()
    png.set(Buffer.from('acTL'), 12)
    const webp = oversized.slice()
    webp.set(Buffer.from('VP8X'), 12)
    webp[20] = 2
    for (const [type, data] of [['gif', oversized], ['png', png], ['webp', webp]]) {
        await assert.rejects(readChatImage(new Blob([data], { type: 'image/' + type }),
            () => assert.fail('animation encoded')), /animated/)
    }
})

test('bounded retries release resources and queued images survive failure', async () => {
    let attempts = 0
    let closed = 0
    const canvas = {
        getContext: () => ({ drawImage(source) { assert.equal(source.width, 8000) } }),
        toBlob(callback) {
            assert.ok(this.width <= 4096 && this.width * this.height <= 6000000)
            attempts++
            callback(jpeg)
        },
    }
    global.document = { createElement: () => canvas }
    global.createImageBitmap = async () => ({
        width: 8000, height: 6000, close() { closed++ },
    })
    global.FileReader = class {
        readAsDataURL(file) {
            this.result = file.size
            this.onload()
        }
    }
    try {
        const failure = readChatImage(jpeg, () => {})
        const next = readChatImage(new Blob(['ok']), () => assert.fail('small image encoded'))
        await assert.rejects(failure, /size limit/)
        assert.equal(await next, 2)
        assert.equal(attempts, 3)
        assert.equal(closed, 1)
        assert.equal(canvas.width, 0)
    } finally {
        delete global.document
        delete global.createImageBitmap
        delete global.FileReader
    }
})
