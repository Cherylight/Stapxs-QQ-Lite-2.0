<template>
    <span ref="slotEl" />
</template>

<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue'
import type { StickerImages } from '@renderer/state/sticker'

import type { WebEmojiSession } from '@renderer/function/utils/webEmojiFolder'

const props = defineProps<{ url: string, alt: string, images: StickerImages, session?: WebEmojiSession }>()
const emit = defineEmits<{ imageError: [error: unknown] }>()
const slotEl = useTemplateRef('slotEl')

// Vue 的点击、键盘和悬浮预览事件都绑定在外层 span，只有 img 跨会话复用。
onMounted(() => {
    watch(() => [props.images, props.url] as const, ([images, url], _, onCleanup) => {
        const image = images.take(url) ?? new Image()
        image.loading = 'lazy'
        image.alt = props.alt
        const session = props.session
        const slot = slotEl.value!
        slot.appendChild(image)
        let observer: IntersectionObserver | undefined
        onCleanup(() => {
            observer?.disconnect()
            images.release(url, image)
        })
        if (image.hasAttribute('src')) return
        if (!session) {
            image.src = url
            return
        }
        // 不能让 img 直接访问需要 HTTP 认证的地址。
        observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return
            observer?.disconnect()
            session.read(url).then(data => {
                if (image.parentElement === slot) image.src = data
            }).catch(error => {
                if (image.parentElement === slot) emit('imageError', error)
            })
        })
        observer.observe(slot)
    }, { immediate: true })
})
</script>
