import assert from 'node:assert/strict'
import test from 'node:test'
import {
    registerWebChatMenu, registerWebChatMove, scopedWebChatMenu, scopedWebChatMove,
    vWebChatTouch, webChatCandidate, WebChatTouchGesture,
} from '../src/renderer/src/function/utils/webChatTouch.ts'

const pt = (x, y = 0) => ({ x, y })

test('edge candidates leave browser navigation alone', () => {
    assert.equal(webChatCandidate(15, 0, true), null)
    assert.equal(webChatCandidate(35, 0, true), 'back')
    assert.equal(webChatCandidate(100, 0, true), 'reply')
    assert.equal(webChatCandidate(100, 0, false), null)
})

test('movement invalidates long-press irreversibly, including a diagonal or reversal', () => {
    const g = new WebChatTouchGesture(pt(200), 'reply')
    g.move(pt(215, 10)) // Above slop but not yet directional.
    assert.equal(g.owner, null)
    assert.equal(g.longPress(), false)
    g.move(pt(200))
    assert.equal(g.longPress(), false)
})

test('a right swipe with no assigned action cannot turn into a reply', () => {
    const g = new WebChatTouchGesture(pt(200), 'reply')
    g.move(pt(280))
    assert.equal(g.owner, 'native')
    g.move(pt(100))
    assert.equal(g.commits(pt(100), 48), false)
    assert.equal(g.longPress(), false)
})

// Minimal DOM doubles exercise the actual directive listeners with deterministic timers.
class Surface {
    style = { overflowY: '' }
    callbacks = new Map()
    events = []
    tags = new Set()
    attrs = new Set()
    classList = {
        set: new Set(),
        add: (x) => this.classList.set.add(x),
        remove: (x) => this.classList.set.delete(x),
    }
    constructor(parent = null, tags = [], attrs = []) {
        this.parent = parent
        this.tags = new Set(tags)
        this.attrs = new Set(attrs)
    }
    matches(selector) { return selector.split(',').some(s => this.tags.has(s) || (s === 'button[data-chat-touch-media]' && this.tags.has('button') && this.attrs.has('data-chat-touch-media')) || (s[0] === '[' && this.attrs.has(s.slice(1, -1)))) }
    closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector) ?? null }
    contains(node) { return node === this || (node?.parent && this.contains(node.parent)) }
    hasAttribute(name) { return this.attrs.has(name) }
    getBoundingClientRect() { return { width: 360, left: 0 } }
    querySelector() { return this.scroll }
    addEventListener(name, fn, opts) { this.callbacks.set(name, { fn, opts }) }
    dispatchEvent(evt) { this.events.push(evt.type) }
    fire(name, attrs) {
        const event = { cancelable: true, preventDefault() { this.prevented = true }, stopImmediatePropagation() { this.stopped = true }, ...attrs }
        const record = this.callbacks.get(name)
        if (record && !record.opts.signal.aborted) record.fn(event)
        return event
    }
}

function fixture(t, { text = false, media = false, nativeControl = null, reply = true } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const root = new Surface(null, [], ['data-web-chat-touch'])
    const doc = new Surface()
    const row = new Surface(root, ['.message'], ['data-chat-touch-menu'])
    const swipe = new Surface(row, [], ['data-chat-touch-move', ...(reply ? ['data-chat-touch-reply'] : [])])
    const control = media || nativeControl
        ? new Surface(swipe, [nativeControl ?? 'button'], media ? ['data-chat-touch-media'] : []) : swipe
    const target = new Surface(control, text ? ['.msg-text'] : media ? ['img'] : [])
    const scroll = new Surface(root)
    scroll.style.overflowY = 'auto'
    root.scroll = scroll
    doc.getSelection = () => ({ isCollapsed: true })
    doc.defaultView = new Surface()
    root.ownerDocument = doc
    let menu = 0
    const visual = []
    registerWebChatMenu(row, () => { menu++ })
    registerWebChatMove(root, () => ({
        beforeHook: () => { scroll.style.overflowY = 'hidden' },
        endHook: () => { scroll.style.overflowY = 'scroll' },
        moveHook: (_, x) => visual.push(x),
        rightLimit: { type: '%', value: 100 },
        moveCondition: { minMove: { type: '%', value: 33 } },
    }))
    registerWebChatMove(swipe, () => ({
        moveHook: (_, x) => visual.push(x),
        leftLimit: { type: 'px', value: 72 },
        moveCondition: { minMove: { type: 'px', value: 48 } },
    }))
    vWebChatTouch.mounted(root, { value: 'chat-a' })
    t.after(() => vWebChatTouch.beforeUnmount(root))
    const fire = (name, x, y = 0, extra = {}) => {
        const touch = { identifier: 1, clientX: x, clientY: y }
        return root.fire(name, { target, changedTouches: [touch], touches: name === 'touchend' ? [] : [touch], ...extra })
    }
    return { root, doc, target, control, row, swipe, scroll, visual, fire, menu: () => menu }
}

test('reply drag has one owner, one commit, and no delayed menu or text selection', t => {
    const f = fixture(t)
    assert.equal(scopedWebChatMenu(f.row), true)
    assert.equal(scopedWebChatMove(f.swipe), true)
    assert.equal(f.root.callbacks.get('touchmove').opts.capture, true)
    assert.equal(f.root.callbacks.get('touchmove').opts.passive, false)
    f.fire('touchstart', 200)
    assert.equal(f.fire('touchmove', 130).prevented, true)
    assert.deepEqual(f.visual, [-70]) // First displacement counted only once.
    assert.equal(f.root.fire('selectstart', { target: f.target }).prevented, true)
    assert.equal(f.row.classList.set.has('web-chat-touch-active'), true)
    t.mock.timers.tick(800)
    assert.equal(f.menu(), 0)
    f.fire('touchend', 130)
    assert.deepEqual(f.swipe.events, ['v-move-left'])
    assert.deepEqual(f.root.events, [])
    assert.equal(f.row.classList.set.size, 0)
    assert.equal(f.root.fire('click', { target: f.target, pointerType: 'touch' }).prevented, true)
})

test('only the app edge can go back; it never also moves a row', t => {
    const f = fixture(t)
    f.fire('touchstart', 35)
    f.fire('touchmove', 155)
    t.mock.timers.tick(500)
    f.fire('touchend', 155)
    assert.deepEqual(f.root.events, ['v-move-right'])
    assert.deepEqual(f.swipe.events, [])
    assert.equal(f.menu(), 0)
    assert.equal(f.scroll.style.overflowY, 'auto')
    f.fire('touchstart', 12)
    assert.equal(f.fire('touchmove', 155).prevented, undefined)
    f.fire('touchend', 155)
    f.fire('touchstart', 200)
    assert.equal(f.fire('touchmove', 345).prevented, undefined)
    t.mock.timers.tick(500)
    f.fire('touchend', 345)
    assert.deepEqual(f.root.events, ['v-move-right'])
    assert.equal(f.menu(), 0)
})

test('cancel, reversing below threshold, and end without move do not commit', t => {
    const f = fixture(t)
    f.fire('touchstart', 35)
    f.fire('touchmove', 175)
    f.doc.fire('pointercancel', { pointerType: 'touch' })
    f.fire('touchend', 175)
    assert.equal(f.scroll.style.overflowY, 'auto')
    f.fire('touchstart', 200)
    f.fire('touchmove', 125)
    f.fire('touchmove', 196)
    f.fire('touchend', 196)
    f.fire('touchstart', 35)
    f.fire('touchend', 200)
    assert.deepEqual(f.root.events, [])
    assert.deepEqual(f.swipe.events, [])
    t.mock.timers.tick(800)
    assert.equal(f.menu(), 0)
})

test('stationary message padding opens the menu only once; desktop right-click is not intercepted', t => {
    const f = fixture(t)
    f.fire('touchstart', 200)
    const earlyContext = f.root.fire('contextmenu', { target: f.target, pointerType: 'touch' })
    assert.equal(earlyContext.prevented, true)
    t.mock.timers.tick(450)
    assert.equal(f.menu(), 1)
    f.fire('touchmove', 130)
    f.fire('touchend', 130)
    assert.deepEqual(f.swipe.events, [])
    assert.equal(f.root.fire('contextmenu', { target: f.target, pointerType: 'mouse' }).stopped, undefined)
})

test('stationary message text opens the app menu and blocks native selection', t => {
    const f = fixture(t, { text: true })
    f.fire('touchstart', 200)
    assert.equal(f.root.fire('selectstart', { target: f.target }).prevented, true)
    const menu = f.root.fire('contextmenu', { target: f.target, pointerType: 'touch' })
    assert.equal(menu.prevented, true)
    t.mock.timers.tick(500)
    assert.equal(f.menu(), 1)
    f.fire('touchend', 200)
    assert.equal(f.root.fire('selectstart', { target: f.target }).prevented, undefined)
})

test('vertical and noncancelable moves do not take over', t => {
    const f = fixture(t, { text: true })
    f.fire('touchstart', 200)
    assert.equal(f.fire('touchmove', 190, 40).prevented, undefined)
    f.fire('touchend', 190, 40)
    f.fire('touchstart', 200)
    f.fire('touchmove', 120, 0, { cancelable: false })
    f.fire('touchend', 120)
    t.mock.timers.tick(500)
    assert.deepEqual(f.swipe.events, [])
    assert.equal(f.menu(), 0)
})

test('image button swipe quotes exactly once and does not open preview', t => {
    const f = fixture(t, { media: true })
    f.fire('touchstart', 200)
    assert.equal(f.fire('touchmove', 125).prevented, true)
    t.mock.timers.tick(500)
    f.fire('touchend', 125)
    assert.deepEqual(f.swipe.events, ['v-move-left'])
    assert.equal(f.menu(), 0)
    assert.equal(f.root.fire('click', { target: f.control, pointerType: 'touch' }).prevented, true)
})

test('image tap still opens preview; a stationary image hold opens only the app menu', t => {
    const f = fixture(t, { media: true })
    f.fire('touchstart', 200)
    f.fire('touchend', 200)
    assert.equal(f.root.fire('click', { target: f.control, pointerType: 'touch' }).prevented, undefined)
    f.fire('touchstart', 200)
    t.mock.timers.tick(450)
    f.fire('touchend', 200)
    assert.equal(f.menu(), 1)
    assert.equal(f.root.fire('click', { target: f.control, pointerType: 'touch' }).prevented, true)
})

test('ordinary controls do not join image swipe or lose native selection', t => {
    const f = fixture(t, { nativeControl: 'input' })
    f.fire('touchstart', 200)
    assert.equal(f.root.fire('selectstart', { target: f.target }).prevented, undefined)
    assert.equal(f.fire('touchmove', 125).prevented, undefined)
    t.mock.timers.tick(500)
    f.fire('touchend', 125)
    assert.deepEqual(f.swipe.events, [])
    assert.equal(f.menu(), 0)
})

test('image in a non-reply row does not become swipeable', t => {
    const f = fixture(t, { media: true, reply: false })
    f.fire('touchstart', 200)
    assert.equal(f.fire('touchmove', 125).prevented, undefined)
    f.fire('touchend', 125)
    assert.deepEqual(f.swipe.events, [])
})
