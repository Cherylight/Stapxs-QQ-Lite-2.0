import type { Directive } from 'vue'

export function isChatComposerToggle(target: EventTarget | null): boolean {
    return Boolean((target as Element | null)?.closest?.('[data-chat-composer-toggle]'))
}

const ROOT = '[data-web-chat-touch]'
const CONTENT = '[data-chat-touch-content]'
const ROW = '[data-chat-touch-move]'
const MENU = '[data-chat-touch-menu]'
const EDITOR_OR_PLAYER = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),video,audio'
const ACTION = 'a[href],button,label,[role="button"]'
const MEDIA = 'button[data-chat-touch-media]'
const SLOP = 10
const INFO_ZONE_START = 0.9
const INFO_SWIPE_DISTANCE = 48

type Owner = 'back' | 'reply' | 'info' | 'menu' | 'native'
type Candidate = 'back' | 'reply' | 'back-reply' | 'info' | null
type ContentBounds = { left: number, width: number, hasInfo: boolean }
type Point = { x: number, y: number }
type InfoDrag = { width: number, turnX: number, returning: boolean }

// A clear rightward retreat cancels even if the panel is still past the open threshold.
function trackInfoDirection(drag: InfoDrag, x: number) {
    const direction = drag.returning ? -1 : 1
    const retreat = (x - drag.turnX) * direction
    if (retreat < 0) drag.turnX = x
    else if (retreat >= 24) {
        drag.returning = !drag.returning
        drag.turnX = x
    }
}

type MoveOptions = {
    beforeHook?: (el: HTMLElement) => void
    moveHook?: (el: HTMLElement, move: number) => void
    endHook?: (el: HTMLElement) => void
    leftLimit?: Distance
    rightLimit?: Distance
    moveCondition?: { minMove: Distance }
}
type Distance = { value: number, type: 'px' | '%' }
type MenuData = { x: number, y: number, target: HTMLElement }

export function webChatCandidate(
    x: number, panelLeft: number, content: ContentBounds | null, hasReply: boolean,
): Candidate {
    // Do not compete with a browser's screen-edge navigation.
    if (x < 24) return null
    if (content?.hasInfo && content.width > 0 && x >= content.left + content.width * INFO_ZONE_START) return 'info'
    const hasBack = content !== null || (x >= panelLeft && x < panelLeft + 48)
    return hasBack ? (hasReply ? 'back-reply' : 'back') : hasReply ? 'reply' : null
}

/** Once a direction owns a gesture, reversing can cancel it but cannot trigger another action. */
export class WebChatTouchGesture {
    owner: Owner | null = null
    moved = false

    readonly start: Point
    readonly candidate: Candidate

    constructor(start: Point, candidate: Candidate) {
        this.start = start
        this.candidate = candidate
    }

    move(point: Point) {
        if (this.owner !== null) return
        const dx = point.x - this.start.x
        const dy = point.y - this.start.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return
        this.moved = true

        const hasBack = this.candidate === 'back' || this.candidate === 'back-reply'
        const hasReply = this.candidate === 'reply' || this.candidate === 'back-reply'
        if (Math.abs(dy) >= Math.abs(dx)) this.owner = 'native'
        else if (Math.abs(dx) >= 2 * Math.abs(dy)) {
            if (dx > 0) this.owner = hasBack ? 'back' : 'native'
            else this.owner = this.candidate === 'info' ? 'info' : hasReply ? 'reply' : 'native'
        }
    }

    longPress() {
        if (this.moved || this.owner !== null) return false
        this.owner = 'menu'
        return true
    }

    distance(point: Point) {
        const dx = point.x - this.start.x
        return this.owner === 'back' ? Math.max(0, dx) : (this.owner === 'reply' || this.owner === 'info') ? Math.min(0, dx) : 0
    }

    commits(point: Point, threshold: number) {
        return threshold > 0 && Math.abs(this.distance(point)) >= threshold
    }
}

const moves = new WeakMap<HTMLElement, () => MoveOptions>()
const menus = new WeakMap<HTMLElement, (event: MenuData) => void>()
const roots = new WeakMap<HTMLElement, { cancel: (element?: HTMLElement) => void, dispose: () => void }>()

export function scopedWebChatMove(el: HTMLElement) {
    return (el.matches(ROOT) || el.matches(ROW)) && Boolean(el.closest(ROOT))
}

export function scopedWebChatMenu(el: HTMLElement) {
    return el.matches(MENU) && Boolean(el.closest(ROOT))
}

export function registerWebChatMove(el: HTMLElement, options: () => MoveOptions) {
    moves.set(el, options)
}

export function registerWebChatMenu(el: HTMLElement, callback: (event: MenuData) => void) {
    menus.set(el, callback)
}

export function cancelWebChatTouch(el: HTMLElement) {
    const root = el.closest<HTMLElement>(ROOT)
    if (root) roots.get(root)?.cancel(el)
}

function px(distance: Distance | undefined, el: HTMLElement) {
    if (!distance) return 0
    return distance.type === '%' ? el.getBoundingClientRect().width * distance.value / 100 : distance.value
}

function point(touch: Touch): Point {
    return { x: touch.clientX, y: touch.clientY }
}

function fromTouch(event: MouseEvent) {
    const input = event as PointerEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }
    if (input.pointerType === 'pen') return false
    if (input.pointerType === 'touch' || input.sourceCapabilities?.firesTouchEvents) return true
    if (input.pointerType === 'mouse') return false
    return undefined
}

function bindWebChatTouch(root: HTMLElement) {
    const doc = root.ownerDocument
    const controller = new AbortController()
    const capture = { capture: true, signal: controller.signal }
    let active: {
        id: number
        target: HTMLElement
        control: WebChatTouchGesture
        row: HTMLElement | null
        messageGesture: boolean
        info?: InfoDrag
        timer?: ReturnType<typeof setTimeout>
        visual?: { el: HTMLElement, end: () => void, scroll: HTMLElement | null, overflow: string, selectionShield: HTMLElement | null }
    } | null = null
    let recent: {
        target: HTMLElement, position: Point, moved: boolean, menu: boolean, until: number
    } | null = null

    const clearTimer = () => {
        if (active?.timer !== undefined) {
            clearTimeout(active.timer)
            active.timer = undefined
        }
    }
    const remember = (position: Point) => {
        if (active) recent = {
            target: active.target,
            position,
            moved: active.control.moved,
            menu: active.control.owner === 'menu',
            until: Date.now() + 800,
        }
    }
    const endVisual = () => {
        const visual = active?.visual
        if (!visual || !active) return
        active.visual = undefined
        visual.selectionShield?.classList.remove('web-chat-touch-active')
        visual.end()
        if (visual.scroll) visual.scroll.style.overflowY = visual.overflow
    }
    const finishInfo = (commit: boolean) => {
        if (!active?.info) return
        active.info = undefined
        root.dispatchEvent(new CustomEvent('v-chat-touch-info-end', { detail: commit }))
    }
    const cancel = (element?: HTMLElement) => {
        if (!active || (element && !element.contains(active.target) && active.visual?.el !== element)) return
        clearTimer()
        endVisual()
        finishInfo(false)
        active = null
    }
    const selectionActive = () => {
        const selection = doc.getSelection()
        return Boolean(selection && !selection.isCollapsed)
    }
    const nativeEvent = (event: MouseEvent) => {
        const source = fromTouch(event)
        if (source !== undefined) return source
        return Boolean(recent && recent.until >= Date.now()
            && Math.hypot(event.clientX - recent.position.x, event.clientY - recent.position.y) < 35)
    }
    const block = (event: Event) => {
        if (event.cancelable) event.preventDefault()
        event.stopImmediatePropagation()
    }

    root.addEventListener('touchstart', event => {
        if (event.touches.length !== 1 || active) {
            cancel()
            return
        }
        const target = event.target as HTMLElement | null
        const touch = event.changedTouches[0] as (Touch & { touchType?: string }) | undefined
        if (!target?.closest || !touch || touch.touchType === 'stylus'
            || isChatComposerToggle(target) || target.closest(ROOT) !== root) return
        const position = point(touch)
        const row = target.closest<HTMLElement>(ROW)
        const menu = target.closest<HTMLElement>(MENU)
        const content = target.closest(CONTENT)
        const bounds = content?.getBoundingClientRect()
        const contentBounds = content && bounds
            ? { left: bounds.left, width: bounds.width, hasInfo: content.hasAttribute('data-chat-touch-info') }
            : null
        const action = target.closest(ACTION)
        const replyRow = Boolean(row?.hasAttribute('data-chat-touch-reply'))
        const replyMedia = action?.matches(MEDIA) && replyRow && row?.contains(action)
        const canUseMessage = !action || Boolean(replyMedia)
        const excluded = Boolean(target.closest(EDITOR_OR_PLAYER)) || selectionActive() || position.x < 24
        const candidate = excluded ? null
            : webChatCandidate(position.x, root.getBoundingClientRect().left, contentBounds, replyRow && canUseMessage)
        active = {
            id: touch.identifier, target, control: new WebChatTouchGesture(position, candidate),
            row, messageGesture: !excluded && canUseMessage && Boolean(menu),
        }
        if (excluded) active.control.owner = 'native'
        remember(position)
        if (active.messageGesture && menu && menus.has(menu)) {
            const started = active
            started.timer = setTimeout(() => {
                started.timer = undefined
                if (active !== started || !root.contains(target) || selectionActive() || !started.control.longPress()) return
                remember(position)
                menus.get(menu)?.({ ...position, target })
            }, 400)
        }
    }, { ...capture, passive: true })

    root.addEventListener('touchmove', event => {
        if (!active) return
        if (event.touches.length !== 1 || !root.contains(active.target)) {
            cancel()
            return
        }
        const touch = Array.from(event.changedTouches).find(t => t.identifier === active?.id)
        if (!touch) return
        const position = point(touch)
        const { control } = active
        if (control.owner === 'menu') {
            block(event)
            return
        }
        if (control.owner === null && selectionActive()) {
            control.owner = 'native'
            clearTimer()
        }
        control.move(position)
        if (control.moved) clearTimer()
        remember(position)
        if (control.owner === 'info') {
            if (!event.cancelable) {
                cancel()
                return
            }
            block(event)
            const drag = active.info ??= { width: root.getBoundingClientRect().width, turnX: position.x, returning: false }
            trackInfoDirection(drag, position.x)
            const offset = Math.max(0, drag.width + control.distance(position))
            root.dispatchEvent(new CustomEvent('v-chat-touch-info-move', { detail: offset }))
            return
        }
        if (control.owner !== 'back' && control.owner !== 'reply') return
        const el = control.owner === 'back' ? root : active.row
        const options = el && moves.get(el)?.()
        if (!el || !options || (!active.visual && !event.cancelable)) {
            // The browser may already own the gesture (for example, native scroll).
            control.owner = 'native'
            return
        }
        block(event)
        if (!active.visual) {
            const scroll = control.owner === 'back' ? root.querySelector<HTMLElement>(':scope > .chat') : null
            const overflow = scroll?.style.overflowY ?? ''
            const selectionShield = active.target.closest<HTMLElement>('.message')
            active.visual = { el, end: () => options.endHook?.(el), scroll, overflow, selectionShield }
            selectionShield?.classList.add('web-chat-touch-active')
            options.beforeHook?.(el)
        }
        const limit = px(control.owner === 'back' ? options.rightLimit : options.leftLimit, el)
        const distance = Math.min(limit, Math.abs(control.distance(position)))
        options.moveHook?.(el, control.owner === 'back' ? distance : -distance)
    }, { ...capture, passive: false })

    root.addEventListener('touchend', event => {
        if (!active) return
        const touch = Array.from(event.changedTouches).find(t => t.identifier === active?.id)
        if (!touch) return
        const { control, visual, target, info } = active
        const position = point(touch)
        remember(position)
        if (control.owner === 'info') {
            if (info) trackInfoDirection(info, position.x)
            const commit = Boolean(info && !info.returning && root.contains(target)
                && control.commits(position, INFO_SWIPE_DISTANCE))
            block(event)
            finishInfo(commit)
            cancel()
            return
        }
        const el = visual?.el
        let threshold = el ? px(moves.get(el)?.().moveCondition?.minMove, el) : 0
        if (control.owner === 'back' && threshold > 0) {
            // A start near the right side must not need travel beyond the screen.
            const room = doc.documentElement.clientWidth - control.start.x
            threshold = Math.min(threshold, Math.max(SLOP, room * 0.65))
        }
        const commit = el && root.contains(target) && root.contains(el) && control.commits(position, threshold)
        if (visual || control.owner === 'menu') block(event)
        cancel()
        if (commit) el.dispatchEvent(new CustomEvent(control.owner === 'back' ? 'v-move-right' : 'v-move-left', {
            detail: control.distance(position),
        }))
    }, { ...capture, passive: false })

    doc.addEventListener('touchstart', event => {
        if (event.touches.length > 1) cancel()
    }, { ...capture, passive: true })
    doc.addEventListener('touchcancel', () => cancel(), capture)
    doc.addEventListener('pointercancel', event => {
        if (event.pointerType === 'touch') cancel()
    }, capture)
    doc.addEventListener('visibilitychange', () => {
        if (doc.hidden) cancel()
    }, capture)
    doc.defaultView?.addEventListener('blur', () => cancel(), capture)
    root.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch') recent = null
    }, capture)

    root.addEventListener('selectstart', event => {
        const target = event.target as HTMLElement | null
        if (active?.visual || active?.info || (active?.messageGesture && target?.closest?.(MENU) === active.target.closest(MENU))) block(event)
    }, capture)
    root.addEventListener('contextmenu', event => {
        const target = event.target as HTMLElement | null
        if (!target?.closest(MENU) || !nativeEvent(event)) return
        // Native controls keep the browser's default action without also opening the app menu.
        if (active?.visual || active?.info || active?.timer !== undefined || active?.control.owner === 'menu'
            || (recent && recent.until >= Date.now() && (recent.moved || recent.menu))) block(event)
        else event.stopImmediatePropagation()
    }, capture)
    root.addEventListener('click', event => {
        const target = event.target as Node | null
        if (recent && recent.until >= Date.now() && (recent.moved || recent.menu)
            && nativeEvent(event) && target
            && (recent.target.contains(target) || target.contains(recent.target))) block(event)
    }, capture)

    return { cancel, dispose: () => { cancel(); controller.abort() } }
}

export const vWebChatTouch: Directive<HTMLElement, string | null> = {
    mounted(el, { value }) {
        if (value !== null) roots.set(el, bindWebChatTouch(el))
    },
    updated(el, { value, oldValue }) {
        if (value === oldValue) return
        if (value === null) {
            roots.get(el)?.dispose()
            roots.delete(el)
        } else if (oldValue === null) roots.set(el, bindWebChatTouch(el))
        else roots.get(el)?.cancel()
    },
    beforeUnmount(el) {
        roots.get(el)?.dispose()
        roots.delete(el)
    },
}
