import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { EmojiFolderItem, WebEmojiSession } from '../function/utils/webEmojiFolder'

export const STICKER_PAGE_SIZE = 48

// 只保存已加载且已脱离组件的图片，不保留事件监听器和聊天组件。
export class StickerImages {
    private images = new Map<string, HTMLImageElement>()

    take(url: string) {
        const image = this.images.get(url)
        this.images.delete(url)
        return image
    }

    release(url: string, image: HTMLImageElement) {
        image.remove()
        if (image.complete && image.naturalWidth > 0) this.images.set(url, image)
    }
}

function readRoaming(key: string) {
    try {
        const urls = JSON.parse(localStorage.getItem(key) ?? 'null')
        if (Array.isArray(urls) && urls.every(url => typeof url === 'string' && /^https?:\/\//i.test(url))) {
            return urls as string[]
        }
    } catch {
        // Private browsing and corrupt cache entries must not block the API request.
    }
    return undefined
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
        const cache = roamingImages.value
        const key = scope && 'ssqq:stickers:v1:' + scope
        const previous = stickerCache.value
        const saved = !previous && key ? readRoaming(key) : undefined
        if (saved) stickerCache.value = saved
        // Revalidate the restored window before asking for the next cumulative page.
        const count = previous && !refresh ? previous.length + STICKER_PAGE_SIZE
            : Math.max(STICKER_PAGE_SIZE, Math.ceil((stickerCache.value?.length ?? 0) / STICKER_PAGE_SIZE) * STICKER_PAGE_SIZE)
        loading.value = true
        try {
            const urls = await fetchPage(count)
            // 手动刷新或切换账号后，丢弃之前发出的请求。
            if (cache !== roamingImages.value) return
            const current = stickerCache.value
            if (current?.length !== urls.length || urls.some((url, i) => current[i] !== url)) {
                stickerCache.value = urls
                if (key) {
                    try {
                        const value = JSON.stringify(urls)
                        if (value.length <= 512 * 1024) localStorage.setItem(key, value)
                        else localStorage.removeItem(key)
                    } catch {
                        // Keep the in-memory list on quota errors.
                    }
                }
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
        roamingImages.value = new StickerImages()
    }

    return {
        loadRoaming, stickerCache, roamingImages, roamingComplete, clearRoaming,
        webSession, folder, localEmojis, localImages, visibleLocalEmojis, showMoreLocal, setFolder,
    }
})
