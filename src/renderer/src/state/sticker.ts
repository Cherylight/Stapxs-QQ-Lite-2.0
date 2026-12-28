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

    async function loadRoaming(fetchPage: (count: number) => Promise<string[]>, paged: boolean) {
        if (loading.value || roamingComplete.value) return
        const cache = roamingImages.value
        const count = (stickerCache.value?.length ?? 0) + STICKER_PAGE_SIZE
        loading.value = true
        try {
            const urls = await fetchPage(count)
            // 手动刷新或切换账号后，丢弃之前发出的请求。
            if (cache !== roamingImages.value) return
            stickerCache.value = urls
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
