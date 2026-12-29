import { defineStore } from 'pinia'
import { computed } from 'vue'
import Emoji from '@renderer/function/model/emoji'
import { useLocalStorage } from '@renderer/function/utils/appUtil'
import { orderResponses, rankEmojis, recordEmoji } from '@renderer/function/utils/recentEmoji'
import { useSettingsStore } from './settings'

export function useRecentEmoji<T>(key: string, limit = 30) {
    const settings = useSettingsStore()
    const history = useLocalStorage<T[]>(key, [])
    const ranked = computed(() =>
        rankEmojis(history.value, settings.sysConfig.record_recent_emoji).slice(0, limit),
    )
    function record(id: T) {
        history.value = recordEmoji(history.value, id, settings.sysConfig.record_recent_emoji, limit)
    }
    return { ranked, record, clear: () => { history.value = [] } }
}

// 回应请求可能在聊天组件卸载后才成功，保留独立于组件的记录。
export const useRecentResponses = defineStore('recentResponses', () => {
    const available = Emoji.responseId
    const { ranked, record } = useRecentEmoji<number>('recent-responses-id', available.length)
    const ids = computed(() => orderResponses(available, ranked.value))
    function recordResponse(id: number) {
        if (available.includes(id)) record(id)
    }
    return { ids, recordResponse }
})
