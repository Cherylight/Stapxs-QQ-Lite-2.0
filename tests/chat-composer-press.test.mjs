import assert from 'node:assert/strict'
import test from 'node:test'
import { vChatComposerPress } from '../src/renderer/src/function/utils/chatComposerPress.ts'

class Button extends EventTarget {
    ownerDocument = new EventTarget()
    disabled = false
    setPointerCapture(id) { this.captured = id }
    fire(name, extra = {}) {
        const event = new Event(name, { cancelable: true })
        Object.assign(event, { pointerType: 'touch', pointerId: 2, isPrimary: true, clientX: 32, clientY: 100, ...extra })
        if ('time' in extra) Object.defineProperty(event, 'timeStamp', { value: extra.time })
        this.dispatchEvent(event)
        return event
    }
}

function fixture(t) {
    const button = new Button()
    const calls = []
    vChatComposerPress.mounted(button, { value: held => calls.push(held) })
    t.after(() => vChatComposerPress.beforeUnmount(button))
    return { button, calls }
}

test('quick touch and compatibility click activate exactly once', t => {
    const { button, calls } = fixture(t)
    button.fire('pointerdown', { time: 0 })
    assert.equal(button.captured, 2)
    button.fire('pointerup', { time: 30 })
    assert.equal(button.fire('click', { pointerType: '', detail: 1 }).defaultPrevented, true)
    assert.deepEqual(calls, [false])
})

test('long hold with slight drift ignores native contextmenu and activates only on release', t => {
    const { button, calls } = fixture(t)
    button.fire('pointerdown', { time: 0 })
    button.fire('pointermove', { clientX: 51, clientY: 104, time: 900 })
    assert.equal(button.fire('contextmenu', { pointerType: '' }).defaultPrevented, true)
    assert.deepEqual(calls, [])
    button.fire('pointerup', { clientX: 51, clientY: 104, time: 1100 })
    button.fire('click', { detail: 1 })
    assert.deepEqual(calls, [true])
})

test('cancel, touch slop, lost capture and extra fingers never toggle', t => {
    const { button, calls } = fixture(t)
    for (const cancel of [
        () => button.fire('pointercancel'),
        () => button.fire('lostpointercapture'),
        () => button.fire('pointermove', { clientX: 90 }),
        () => button.ownerDocument.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch', pointerId: 3 })),
    ]) {
        button.fire('pointerdown')
        cancel()
        button.fire('pointerup')
        button.fire('click', { detail: 1 })
    }
    assert.deepEqual(calls, [])
})

test('keyboard, mouse, right-click and pen retain their original actions', t => {
    const { button, calls } = fixture(t)
    button.fire('pointerdown')
    button.fire('pointerup')
    button.fire('click', { detail: 0, pointerType: '' })
    button.fire('pointerdown', { pointerType: 'mouse' })
    button.fire('click', { detail: 1, pointerType: 'mouse' })
    button.fire('contextmenu', { pointerType: 'mouse' })
    button.fire('pointerdown', { pointerType: 'pen' })
    button.fire('pointerup', { pointerType: 'pen' })
    button.fire('click', { detail: 1, pointerType: 'pen' })
    assert.deepEqual(calls, [false, false, false, true, false])
})
