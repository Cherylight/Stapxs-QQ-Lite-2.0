import type { Directive } from 'vue'

const TOUCH_SLOP = 24
const HOLD_TIME = 400

const buttons = new WeakMap<HTMLButtonElement, { dispose: () => void, activate: (held: boolean) => void }>()

// Keep touch activation on one path. Browsers may also send a compatibility click after pointerup.
export const vChatComposerPress: Directive<HTMLButtonElement, (held: boolean) => void> = {
    mounted(button, { value }) {
        const controller = new AbortController()
        const options = { signal: controller.signal }
        const binding = { dispose: () => controller.abort(), activate: value }
        buttons.set(button, binding)
        let press: { id: number, x: number, y: number, time: number } | null = null
        let touchSequence = false

        const drifted = (event: PointerEvent) => Boolean(press
            && Math.hypot(event.clientX - press.x, event.clientY - press.y) > TOUCH_SLOP)
        const clear = (event: PointerEvent) => {
            if (event.pointerId === press?.id) press = null
        }

        button.ownerDocument.addEventListener('pointerdown', event => {
            if (press && event.pointerType === 'touch' && event.pointerId !== press.id) press = null
        }, { ...options, capture: true })
        button.addEventListener('pointerdown', event => {
            touchSequence = event.pointerType === 'touch'
            if (!touchSequence || !event.isPrimary || button.disabled) return
            press = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp }
            event.preventDefault()
            // Preserve ownership when the finger drifts onto a sibling.
            button.setPointerCapture(event.pointerId)
        }, options)
        button.addEventListener('pointermove', event => {
            if (event.pointerId === press?.id && drifted(event)) press = null
        }, options)
        button.addEventListener('pointerup', event => {
            if (event.pointerId !== press?.id) return
            const held = event.timeStamp - press.time >= HOLD_TIME
            const activate = !drifted(event) && !button.disabled
            press = null
            if (activate) binding.activate(held)
        }, options)
        button.addEventListener('pointercancel', clear, options)
        button.addEventListener('lostpointercapture', clear, options)
        button.addEventListener('keydown', () => { touchSequence = false }, options)
        button.addEventListener('click', event => {
            if (touchSequence && (event.detail > 0 || (event as PointerEvent).pointerType === 'touch')) {
                event.preventDefault()
                return
            }
            binding.activate(false)
        }, options)
        button.addEventListener('contextmenu', event => {
            event.preventDefault()
            if (!touchSequence && (event as PointerEvent).pointerType !== 'touch') binding.activate(true)
        }, options)
    },
    updated(button, { value }) {
        const binding = buttons.get(button)
        if (binding) binding.activate = value
    },
    beforeUnmount(button) {
        buttons.get(button)?.dispose()
        buttons.delete(button)
    },
}
