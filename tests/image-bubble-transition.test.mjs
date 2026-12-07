import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
    carryOptimisticImagePreviews,
    findPendingFakeMessage,
    getOptimisticImagePreview,
    getStableMessageKey,
    isUsableImagePreviewUrl,
    resolveDisplayImageSrc,
} from '../src/renderer/src/function/utils/imageTransition.ts'

test('getStableMessageKey remains invariant when optimistic message_id transitions to confirmed ID', () => {
    const optimistic = { fake_message_id: 'uuid-1', message_id: 'uuid-1' }
    assert.equal(getStableMessageKey(optimistic), 'uuid-1')

    optimistic.message_id = '987654321'
    assert.equal(getStableMessageKey(optimistic), 'uuid-1')

    assert.equal(getStableMessageKey({ message_id: 12345 }), '12345')
    assert.equal(getStableMessageKey(undefined), '')
})

test('isUsableImagePreviewUrl accepts renderable image URLs and rejects raw filenames', () => {
    assert.equal(isUsableImagePreviewUrl('data:image/png;base64,iVBORw0KGgo='), true)
    assert.equal(isUsableImagePreviewUrl('blob:https://app.local/123'), true)
    assert.equal(isUsableImagePreviewUrl('https://multimedia.nt.qq.com.cn/download?id=1'), true)
    assert.equal(isUsableImagePreviewUrl('http://localhost:8080/proxy?url=a'), true)
    assert.equal(isUsableImagePreviewUrl('asset://localhost/emoji.webp'), true)
    assert.equal(isUsableImagePreviewUrl('capacitor://localhost/img.png'), true)

    assert.equal(isUsableImagePreviewUrl('ABCDEF1234.jpg'), false)
    assert.equal(isUsableImagePreviewUrl('base64://abc'), false)
    assert.equal(isUsableImagePreviewUrl(''), false)
    assert.equal(isUsableImagePreviewUrl('   '), false)
    assert.equal(isUsableImagePreviewUrl(undefined), false)
})

test('carryOptimisticImagePreviews maps previews by image ordinal across index shifts without polluting JSON', () => {
    // Reply + image where OneBot inserts an @at and space text before the image
    const prevSegments = [
        { type: 'reply', id: '42' },
        { type: 'image', file: 'base64://aaa', url: 'data:image/png;base64,AAA' },
        { type: 'text', text: 'caption' },
        { type: 'image', file: 'base64://bbb', url: 'data:image/png;base64,BBB' },
    ]
    const nextSegments = [
        { type: 'reply', id: '42' },
        { type: 'at', qq: '10001' },
        { type: 'text', text: ' ' },
        { type: 'image', file: '1.png', url: 'https://nt.qq.com/img1' },
        { type: 'text', text: 'caption' },
        { type: 'image', file: '2.png', url: 'https://nt.qq.com/img2' },
    ]

    const unwrap = (v) => (v && v.__raw ? v.__raw : v)
    const proxiedPrev = prevSegments.map((seg) => ({ ...seg, __raw: seg }))
    carryOptimisticImagePreviews(proxiedPrev, nextSegments, unwrap)

    assert.equal(getOptimisticImagePreview(nextSegments[3]), 'data:image/png;base64,AAA')
    assert.equal(getOptimisticImagePreview(nextSegments[5]), 'data:image/png;base64,BBB')
    // Must not add enumerable properties to serialized message segments
    assert.deepEqual(Object.keys(nextSegments[3]), ['type', 'file', 'url'])
    assert.equal(JSON.stringify(nextSegments[3]), '{"type":"image","file":"1.png","url":"https://nt.qq.com/img1"}')

    // Chained replacement preserves original local data preview
    const thirdSegments = [
        { type: 'image', file: '1b.png', url: 'https://nt.qq.com/img1-reloaded' },
        { type: 'image', file: '2b.png', url: 'https://nt.qq.com/img2-reloaded' },
    ]
    carryOptimisticImagePreviews(nextSegments, thirdSegments)
    assert.equal(getOptimisticImagePreview(thirdSegments[0]), 'data:image/png;base64,AAA')
    assert.equal(getOptimisticImagePreview(thirdSegments[1]), 'data:image/png;base64,BBB')
})

test('carryOptimisticImagePreviews ignores non-renderable pre-send file names', () => {
    const prevSegments = [{ type: 'image', file: 'local-cache-name.jpg', url: 'local-cache-name.jpg' }]
    const nextSegments = [{ type: 'image', file: 'server.jpg', url: 'https://nt.qq.com/server.jpg' }]
    carryOptimisticImagePreviews(prevSegments, nextSegments)
    assert.equal(getOptimisticImagePreview(nextSegments[0]), undefined)
})

test('resolveDisplayImageSrc keeps loaded preview during remote fetch and swaps once ready', () => {
    const localDataUrl = 'data:image/png;base64,AAA'
    const remoteUrl = 'https://multimedia.nt.qq.com.cn/download?id=1'

    // 1. Incoming image from another user renders directly
    assert.deepEqual(
        resolveDisplayImageSrc({ targetSrc: remoteUrl }),
        { src: remoteUrl, shouldPreloadTarget: false, isFallback: false },
    )

    // 2. Optimistic self-sent image renders local data URI directly
    assert.deepEqual(
        resolveDisplayImageSrc({ targetSrc: localDataUrl }),
        { src: localDataUrl, shouldPreloadTarget: false, isFallback: false },
    )

    // 3. Confirmed remote URL arrives while local data URI is loaded: stay on local preview and preload remote
    assert.deepEqual(
        resolveDisplayImageSrc({
            targetSrc: remoteUrl,
            loadedSrc: localDataUrl,
            optimisticPreviewSrc: localDataUrl,
        }),
        { src: localDataUrl, shouldPreloadTarget: true, isFallback: true },
    )

    // 4. Fast confirmation before initial @load still keeps optimistic local preview while preloading remote
    assert.deepEqual(
        resolveDisplayImageSrc({
            targetSrc: remoteUrl,
            optimisticPreviewSrc: localDataUrl,
        }),
        { src: localDataUrl, shouldPreloadTarget: true, isFallback: true },
    )

    // 5. Once background preload finishes, switch seamlessly to preloaded remote URL
    assert.deepEqual(
        resolveDisplayImageSrc({
            targetSrc: remoteUrl,
            readyTransition: { target: remoteUrl, src: remoteUrl },
            loadedSrc: localDataUrl,
            optimisticPreviewSrc: localDataUrl,
        }),
        { src: remoteUrl, shouldPreloadTarget: false, isFallback: false },
    )

    // 6. Broken forwarded pre-send URL that already errored must NOT block valid confirmed URL
    const brokenOldUrl = 'https://expired.qq.com/old.jpg'
    assert.deepEqual(
        resolveDisplayImageSrc({
            targetSrc: remoteUrl,
            optimisticPreviewSrc: brokenOldUrl,
            failedSrc: brokenOldUrl,
        }),
        { src: remoteUrl, shouldPreloadTarget: false, isFallback: false },
    )

    // 7. Empty targetSrc with no fallback returns empty (shows load failure UI)
    assert.deepEqual(
        resolveDisplayImageSrc({ targetSrc: '' }),
        { src: '', shouldPreloadTarget: false, isFallback: false },
    )

    // 8. Empty targetSrc with valid loaded preview keeps preview visible
    assert.deepEqual(
        resolveDisplayImageSrc({ targetSrc: '', loadedSrc: localDataUrl }),
        { src: localDataUrl, shouldPreloadTarget: false, isFallback: true },
    )
})

test('findPendingFakeMessage matches index 0, prioritizes exact message_id, and ignores other senders', () => {
    const onlyMsg = { message_id: 'uuid-0', fake_msg: true }
    assert.equal(findPendingFakeMessage([onlyMsg], 10001, 10001, '999'), onlyMsg)

    const firstSent = { message_id: '501', fake_msg: false }
    const secondSent = { message_id: 'uuid-2', fake_msg: true }
    assert.equal(findPendingFakeMessage([firstSent, secondSent], 10001, '10001', 501), firstSent)
    assert.equal(findPendingFakeMessage([firstSent, secondSent], 10001, 10001, 502), secondSent)

    // Already confirmed message (fake_msg === undefined) is ignored
    assert.equal(findPendingFakeMessage([{ message_id: '501', fake_msg: undefined }], 10001, 10001, 501), null)
    // Message from another sender is ignored
    assert.equal(findPendingFakeMessage([secondSent], 20002, 10001, 502), null)
})

test('MsgBody.vue and msg.ts wire stable keys and seamless image source transitions', () => {
    const msgBodySource = readFileSync(
        new URL('../src/renderer/src/components/MsgBody.vue', import.meta.url),
        'utf8',
    )
    const msgSource = readFileSync(
        new URL('../src/renderer/src/function/msg.ts', import.meta.url),
        'utf8',
    )

    // Segment wrapper and slot keys must use stableMessageKey rather than mutable data.message_id
    assert.match(msgBodySource, /:key="stableMessageKey \+ '-m-' \+ index"/)
    assert.match(msgBodySource, /\$\{stableMessageKey\.value\}-\$\{index\}/)
    // Image preview button must not key on getImgSrc(...) which destroys the loaded <img> on URL swap
    assert.doesNotMatch(msgBodySource, /:key="getImgSrc\(/)
    // Image element binds getDisplayImgSrc and passes index to imageLoaded
    assert.match(msgBodySource, /:src="getDisplayImgSrc\(item, Number\(index\)\)"/)
    assert.match(msgBodySource, /@load="imageLoaded\(\$event, Number\(index\)\)"/)

    // msg.ts carries optimistic previews before replacing fakeMsg.message in both getSendMsg and newMsg
    const carryMatches = msgSource.match(/carryOptimisticImagePreviews\(fakeMsg\.message, trueMsg\[0\]\.message, toRaw\)/g)
    assert.equal(carryMatches?.length, 2)
    // sendMsgBack guards against overwriting already-resolved fake_msg
    assert.match(msgSource, /item\.message_id == messageId \|\| item\.fake_message_id == messageId/)
    assert.match(msgSource, /if \(item\.fake_msg === true\)/)
})
