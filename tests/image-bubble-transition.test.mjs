import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
    carryOptimisticImagePreviews,
    findImageSegmentByIdentity,
    findPendingFakeMessage,
    getImageSegmentIdentity,
    getOptimisticImagePreview,
    getSegmentRenderKey,
    getStableMessageKey,
    hasConfirmedOptimisticMessage,
    hasUnresolvedOptimisticMessage,
    isUsableImagePreviewUrl,
    PendingSelfNoticeBuffer,
    reconcileOptimisticWithExisting,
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

test('P2: image segment identity and render key stay invariant when @/text segments shift indices', () => {
    const prevSegments = [
        { type: 'reply', id: '42' },
        { type: 'image', file: 'base64://aaa', url: 'data:image/png;base64,AAA' },
        { type: 'image', file: 'marketface', url: 'https://gxh.vip.qq.com/mface.png' },
        { type: 'image', file: 'base64://bbb', url: 'data:image/png;base64,BBB' },
    ]
    const nextSegments = [
        { type: 'reply', id: '42' },
        { type: 'at', qq: '10001' },
        { type: 'text', text: ' ' },
        { type: 'image', file: '1.png', url: 'https://nt.qq.com/img1' },
        { type: 'image', file: 'marketface', url: 'https://gxh.vip.qq.com/mface.png' },
        { type: 'image', file: '2.png', url: 'https://nt.qq.com/img2' },
    ]

    // Image 0 moved from index 1 to index 3 (the old index of Image 1!), yet keeps img-0 identity
    assert.equal(getImageSegmentIdentity(prevSegments, 1), 'img-0')
    assert.equal(getImageSegmentIdentity(prevSegments, 2), null) // marketface excluded
    assert.equal(getImageSegmentIdentity(prevSegments, 3), 'img-1')

    assert.equal(getImageSegmentIdentity(nextSegments, 3), 'img-0')
    assert.equal(getImageSegmentIdentity(nextSegments, 4), null)
    assert.equal(getImageSegmentIdentity(nextSegments, 5), 'img-1')

    assert.equal(getSegmentRenderKey('uuid-1', prevSegments, 1), 'uuid-1-img-0')
    assert.equal(getSegmentRenderKey('uuid-1', nextSegments, 3), 'uuid-1-img-0')
    assert.equal(getSegmentRenderKey('uuid-1', prevSegments, 3), 'uuid-1-img-1')
    assert.equal(getSegmentRenderKey('uuid-1', nextSegments, 5), 'uuid-1-img-1')

    assert.equal(findImageSegmentByIdentity(nextSegments, 'img-0')?.index, 3)
    assert.equal(findImageSegmentByIdentity(nextSegments, 'img-1')?.index, 5)
    assert.equal(findImageSegmentByIdentity(nextSegments, 'img-2'), null)
})

test('resolveDisplayImageSrc keeps loaded preview during remote fetch, prefers optimistic preview over mismatched loadedSrc, and unsticks on preload failure', () => {
    const localDataUrl = 'data:image/png;base64,AAA'
    const otherDataUrl = 'data:image/png;base64,BBB'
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

    // 5. P2: Mismatched loadedSrc never overrides the segment's own optimisticPreviewSrc
    assert.deepEqual(
        resolveDisplayImageSrc({
            targetSrc: remoteUrl,
            loadedSrc: otherDataUrl,
            optimisticPreviewSrc: localDataUrl,
        }),
        { src: localDataUrl, shouldPreloadTarget: true, isFallback: true },
    )

    // 6. P2: Without optimisticPreviewSrc, failed preload stops sticking on stale loadedSrc so error/target state resolves
    assert.deepEqual(
        resolveDisplayImageSrc({
            targetSrc: remoteUrl,
            loadedSrc: otherDataUrl,
            preloadFailed: true,
        }),
        { src: remoteUrl, shouldPreloadTarget: false, isFallback: false },
    )

    // 7. Once background preload finishes, switch seamlessly to preloaded remote URL
    assert.deepEqual(
        resolveDisplayImageSrc({
            targetSrc: remoteUrl,
            readyTransition: { target: remoteUrl, src: remoteUrl },
            loadedSrc: localDataUrl,
            optimisticPreviewSrc: localDataUrl,
        }),
        { src: remoteUrl, shouldPreloadTarget: false, isFallback: false },
    )

    // 8. Broken forwarded pre-send URL that already errored must NOT block valid confirmed URL
    const brokenOldUrl = 'https://expired.qq.com/old.jpg'
    assert.deepEqual(
        resolveDisplayImageSrc({
            targetSrc: remoteUrl,
            optimisticPreviewSrc: brokenOldUrl,
            failedSrc: brokenOldUrl,
        }),
        { src: remoteUrl, shouldPreloadTarget: false, isFallback: false },
    )

    // 9. Empty targetSrc with no fallback returns empty (shows load failure UI)
    assert.deepEqual(
        resolveDisplayImageSrc({ targetSrc: '' }),
        { src: '', shouldPreloadTarget: false, isFallback: false },
    )

    // 10. Empty targetSrc with valid loaded preview keeps preview visible
    assert.deepEqual(
        resolveDisplayImageSrc({ targetSrc: '', loadedSrc: localDataUrl }),
        { src: localDataUrl, shouldPreloadTarget: false, isFallback: true },
    )
})

test('P1: findPendingFakeMessage requires exact message_id match and never guesses another pending message', () => {
    const msgA = { fake_message_id: 'uuid-a', message_id: 'uuid-a', fake_msg: true }
    const msgB = { fake_message_id: 'uuid-b', message_id: 'uuid-b', fake_msg: true }

    // Rapid A, B sent: A's notice arrives with server ID 501 before sendMsgBack(uuid-a) -> must NOT match msgB!
    assert.equal(findPendingFakeMessage([msgA, msgB], 10001, 10001, 501), null)
    assert.equal(hasUnresolvedOptimisticMessage([msgA, msgB]), true)

    // Once sendMsgBack assigns server ID 501 to msgA, exact match finds msgA at index 0
    msgA.message_id = '501'
    msgA.fake_msg = false
    assert.equal(findPendingFakeMessage([msgA, msgB], 10001, '10001', 501), msgA)

    // Confirmed message (fake_msg === undefined) is ignored by findPendingFakeMessage but seen by hasConfirmedOptimisticMessage
    msgA.fake_msg = undefined
    assert.equal(findPendingFakeMessage([msgA, msgB], 10001, 10001, 501), null)
    assert.equal(hasConfirmedOptimisticMessage([msgA, msgB], 501), true)
    assert.equal(hasConfirmedOptimisticMessage([msgA, msgB], 502), false)

    // Message from another sender is ignored even if ID matches
    assert.equal(findPendingFakeMessage([msgB], 20002, 10001, 'uuid-b'), null)

    // When all sendMsgBack have assigned IDs, hasUnresolvedOptimisticMessage is false
    msgB.message_id = '502'
    msgB.fake_msg = false
    assert.equal(hasUnresolvedOptimisticMessage([msgA, msgB]), false)
})

test('P1: PendingSelfNoticeBuffer stashes out-of-order notices, claims by ID, flushes unmatched, and expires via fallback timer', async () => {
    const buffer = new PendingSelfNoticeBuffer(30)
    const expired = []
    const flushed = []

    buffer.stash(501, { id: 501, body: 'A' }, (val) => expired.push(val))
    buffer.stash(502, { id: 502, body: 'other-device' }, (val) => expired.push(val))
    assert.equal(buffer.size, 2)

    assert.deepEqual(buffer.take(501), { id: 501, body: 'A' })
    assert.equal(buffer.take(501), undefined)
    assert.equal(buffer.size, 1)

    buffer.flushAll((val) => flushed.push(val))
    assert.deepEqual(flushed, [{ id: 502, body: 'other-device' }])
    assert.equal(buffer.size, 0)

    // Fallback timer replays unmatched notice when sendMsgBack never arrives
    buffer.stash(503, { id: 503, body: 'orphan' }, (val) => expired.push(val))
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.deepEqual(expired, [{ id: 503, body: 'orphan' }])
    assert.equal(buffer.size, 0)
    buffer.clear()
})

test('MsgBody.vue and msg.ts wire stable image identities, seamless transitions, and out-of-order notice stashing', () => {
    const msgBodySource = readFileSync(
        new URL('../src/renderer/src/components/MsgBody.vue', import.meta.url),
        'utf8',
    )
    const msgSource = readFileSync(
        new URL('../src/renderer/src/function/msg.ts', import.meta.url),
        'utf8',
    )

    // Segment wrapper and slot keys must use image identity / stableMessageKey rather than raw index or mutable data.message_id
    assert.match(msgBodySource, /:key="getSegmentRenderKey\(stableMessageKey, data\.message, Number\(index\)\)"/)
    assert.match(msgBodySource, /\$\{stableMessageKey\.value\}-\$\{getImageIdentity\(index\)\}/)
    // Image preview button must not key on getImgSrc(...) which destroys the loaded <img> on URL swap
    assert.doesNotMatch(msgBodySource, /:key="getImgSrc\(/)
    // Image element binds getDisplayImgSrc and passes getImageIdentity to imageLoaded
    assert.match(msgBodySource, /:src="getDisplayImgSrc\(item, Number\(index\)\)"/)
    assert.match(msgBodySource, /@load="imageLoaded\(\$event, getImageIdentity\(Number\(index\)\)\)"/)
    assert.match(msgBodySource, /findImageSegmentByIdentity\(data\.message, imageId\)/)

    // msg.ts carries optimistic previews in shared applyConfirmedFakeMessage and uses exact-ID + stash + dedupe logic
    const chatSource = readFileSync(
        new URL('../src/renderer/src/pages/Chat.vue', import.meta.url),
        'utf8',
    )
    assert.match(msgSource, /carryOptimisticImagePreviews\(fakeMsg\.message, parsedList\[0\]\.message, toRaw\)/)
    assert.match(msgSource, /pendingSelfNotices\.stash\(/)
    assert.match(msgSource, /pendingSelfNotices\.take\(msg\.message_id\)/)
    assert.match(msgSource, /hasConfirmedOptimisticMessage\(chatStore\.messageList, info\.message_id\)/)
    assert.match(msgSource, /item\.message_id == messageId \|\| item\.fake_message_id == messageId/)
    assert.match(msgSource, /reconcileOptimisticWithExisting\(\s*chatStore\.messageList,\s*matchedItem,\s*msg\.message_id/)
    assert.match(chatSource, /function maybeTrimOversizedList[\s\S]*?list\.some\(\(item\) => item\?\.fake_msg !== undefined\)/)
})

test('reconcileOptimisticWithExisting deduplicates concurrent history reload and preserves optimistic previews/key', () => {
    // Adjacent tail duplicate (history reload landed right before matched optimistic message)
    const fakeMsg = {
        fake_message_id: 'uuid-1',
        message_id: 'uuid-1',
        fake_msg: true,
        revoke: true,
        message: [{ type: 'image', url: 'data:image/png;base64,AAA' }],
        raw_message: '[图片]',
        time: 100,
    }
    const confirmedFromHistory = {
        message_id: '9001',
        message: [{ type: 'image', url: 'https://nt.qq.com/9001.png' }],
        raw_message: '[图片]',
        time: 101,
    }
    const list1 = [{ message_id: '9000' }, confirmedFromHistory, fakeMsg]
    const surviving1 = reconcileOptimisticWithExisting(list1, fakeMsg, 9001)
    assert.equal(surviving1, fakeMsg)
    assert.equal(list1.length, 2)
    assert.equal(fakeMsg.message_id, '9001')
    assert.equal(fakeMsg.fake_message_id, 'uuid-1')
    assert.equal(fakeMsg.fake_msg, undefined)
    assert.equal(fakeMsg.revoke, false)
    assert.equal(getOptimisticImagePreview(fakeMsg.message[0]), 'data:image/png;base64,AAA')

    // Non-adjacent duplicate (another peer message arrived after confirmedFromHistory2)
    const fakeMsg2 = {
        fake_message_id: 'uuid-2',
        message_id: 'uuid-2',
        fake_msg: true,
        message: [{ type: 'image', url: 'data:image/png;base64,BBB' }],
    }
    const confirmedFromHistory2 = {
        message_id: '9002',
        message: [{ type: 'image', url: 'https://nt.qq.com/9002.png' }],
    }
    const list2 = [confirmedFromHistory2, { message_id: '9003' }, fakeMsg2]
    const surviving2 = reconcileOptimisticWithExisting(list2, fakeMsg2, 9002)
    assert.equal(surviving2, confirmedFromHistory2)
    assert.deepEqual(list2.map((m) => m.message_id), ['9002', '9003'])
    assert.equal(confirmedFromHistory2.fake_message_id, 'uuid-2')
    assert.equal(getOptimisticImagePreview(confirmedFromHistory2.message[0]), 'data:image/png;base64,BBB')

    // No duplicate -> returns null and leaves list untouched
    const list3 = [{ message_id: '9004' }, fakeMsg2]
    assert.equal(reconcileOptimisticWithExisting(list3, fakeMsg2, 9005), null)
    assert.equal(list3.length, 2)
})
