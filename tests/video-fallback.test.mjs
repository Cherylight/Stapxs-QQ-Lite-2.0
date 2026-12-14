import assert from 'node:assert/strict'
import test from 'node:test'
import { needsVideoFallback } from '../src/renderer/src/function/utils/videoFallback.ts'

const video = { readyState: 4, videoWidth: 0, videoHeight: 0, error: null }

test('audio-only playback is detected after data arrives, even without a media error', () => {
    for (const readyState of [0, 1, 2, 3, 4]) {
        assert.equal(needsVideoFallback({ ...video, readyState }), readyState >= 2)
    }
})

test('keep playable video and ignore cancelled loads', () => {
    assert.equal(needsVideoFallback({ ...video, videoWidth: 2880, videoHeight: 2160 }), false)
    assert.equal(needsVideoFallback({ ...video, error: { code: 1 } }), false)
})

test('network, decode and unsupported source errors offer alternatives', () => {
    for (const code of [2, 3, 4]) {
        assert.equal(needsVideoFallback({ ...video, readyState: 0, error: { code } }), true)
    }
})
