import { readRoaming, saveRoaming, stickerDisk } from '../function/utils/stickerCache.ts'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { EmojiFolderItem, WebEmojiSession } from '../function/utils/webEmojiFolder'

export const STICKER_PAGE_SIZE = 48

// 只保存已加载且已脱离组件的图片，不保留事件监听器和聊天组件。
export class StickerImages {
    private images = new Map<string, HTMLImageElement>()

    private scope?: string
    private previews = new Map<string, string>()
    private pending = new Map<string, Promise<string>>()
    private requests = new Map<string, AbortController>()
    private listed?: Set<string>
    private blocked = new Set<string>()

    constructor(scope?: string) {
        this.scope = scope
    }

    preview(url: string) {
        return this.previews.get(url) ?? url
    }

    async thumbnail(url: string) {
        const scope = this.scope
        if (!scope || (this.listed && !this.listed.has(url)) || !/^https?:\/\//i.test(url)) return url
        const existing = this.previews.get(url) ?? this.pending.get(url)
        if (existing) return existing
        const controller = new AbortController()
        const { signal } = controller
        this.requests.set(url, controller)
        const timer = setTimeout(() => controller.abort(), 15000)
        const task = (async () => {
            let blob = await stickerDisk.read([scope, url], '')
            signal.throwIfAborted()
            if (!blob) {
                const origin = new URL(url).origin
                if (this.blocked.has(origin)) return url
                // A CDN may allow image tags but forbid JS reads. Keep native loading in that case.
                const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
                    .catch(() => { if (!signal.aborted) this.blocked.add(origin) })
                if (!response?.ok) return url
                blob = await response.blob()
                if (!blob.size || !blob.type.startsWith('image/')) return url
                signal.throwIfAborted()
                await stickerDisk.save([scope, url], '', blob)
            }
            signal.throwIfAborted()
            const src = URL.createObjectURL(blob)
            this.previews.set(url, src)
            return src
        })().catch(() => url).finally(() => {
            clearTimeout(timer)
            this.pending.delete(url)
            this.requests.delete(url)
        })
        this.pending.set(url, task)
        return task
    }

    retain(urls: string[]) {
        const keep = new Set(urls)
        this.listed = keep
        for (const [url, request] of this.requests) {
            if (!keep.has(url)) request.abort()
        }
        for (const [url, src] of this.previews) {
            if (keep.has(url)) continue
            URL.revokeObjectURL(src)
            this.previews.delete(url)
        }
        for (const url of this.images.keys()) {
            if (!keep.has(url)) this.images.delete(url)
        }
    }

    dispose() {
        this.retain([])
    }

    take(url: string) {
        const image = this.images.get(url)
        this.images.delete(url)
        return image
    }

    release(url: string, image: HTMLImageElement) {
        image.remove()
        if (this.listed && !this.listed.has(url)) return
        if (image.complete && image.naturalWidth > 0) this.images.set(url, image)
    }
}

export const useStickerStore = defineStore('sticker', () => {
    const stickerCache = shallowRef<string[]>()
    const roamingImages = shallowRef(new StickerImages())
    const loading = ref(false)
    const roamingComplete = ref(false)
    const localImages = shallowRef(new StickerImages())
    const webSession = shallowRef<WebEmojiSession>()
    const folder = ref<string>()
    const localEmojis = shallowRef<EmojiFolderItem[]>([])
    const localCount = ref(STICKER_PAGE_SIZE)
    const visibleLocalEmojis = computed(() => localEmojis.value.slice(0, localCount.value))

    function showMoreLocal() {
        if (localCount.value < localEmojis.value.length) localCount.value += STICKER_PAGE_SIZE
    }

    function setFolder(path?: string, items: EmojiFolderItem[] = [], session?: WebEmojiSession) {
        webSession.value?.dispose()
        webSession.value = session
        folder.value = path
        localEmojis.value = items
        localCount.value = STICKER_PAGE_SIZE
        localImages.value = new StickerImages()
    }

    async function loadRoaming(fetchPage: (count: number) => Promise<string[]>, paged: boolean, scope?: string, refresh = false) {
        if (loading.value || (roamingComplete.value && !refresh)) return
        const previous = stickerCache.value
        if (!previous && scope) {
            roamingImages.value.dispose()
            roamingImages.value = new StickerImages(scope)
        }
        const cache = roamingImages.value
        loading.value = true
        try {
            if (!previous && scope) {
                const saved = await readRoaming(scope)
                if (cache !== roamingImages.value) return
                if (saved) {
                    cache.retain(saved)
                    stickerCache.value = saved
                }
            }
            // Revalidate the same cumulative window when restoring or refreshing.
            const pages = Math.ceil((stickerCache.value?.length ?? 0) / STICKER_PAGE_SIZE)
            const count = previous && !refresh ? previous.length + STICKER_PAGE_SIZE : Math.max(1, pages) * STICKER_PAGE_SIZE
            const urls = await fetchPage(count)
            // 手动刷新或切换账号后，丢弃之前发出的请求。
            if (cache !== roamingImages.value) return
            const current = stickerCache.value
            if (current?.length !== urls.length || urls.some((url, i) => current[i] !== url)) {
                cache.retain(urls)
                stickerCache.value = urls
                if (scope) await saveRoaming(scope, urls)
                if (cache !== roamingImages.value) return
            }
            roamingComplete.value = !paged || urls.length < count
        } finally {
            if (cache === roamingImages.value) loading.value = false
        }
    }

    function clearRoaming() {
        loading.value = false
        stickerCache.value = undefined
        roamingComplete.value = false
        roamingImages.value.dispose()
        roamingImages.value = new StickerImages()
    }

    return {
        loadRoaming, stickerCache, roamingImages, roamingComplete, clearRoaming,
        webSession, folder, localEmojis, localImages, visibleLocalEmojis, showMoreLocal, setFolder,
    }
})
