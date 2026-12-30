import { ChatInfoElem, MergeStackData } from '@renderer/function/elements/information'
import { defineStore } from 'pinia'
import { nextTick, ref, shallowReactive, watch } from 'vue'
import { createReactionCache, type Reaction } from '@renderer/function/utils/reactions'
import { createPokeCache, type PagePoke } from '@renderer/function/utils/pokeUtil'
import { createRecentChats } from '@renderer/function/utils/recentChats'
import { HISTORY_PAGE_SIZE } from '@renderer/function/utils/emptyHistory'

export const useChatStore = defineStore('chat', () => {
    const chatInfo = ref<ChatInfoElem>({
        show: { type: '', id: 0, name: '', avatar: '' },
        info: {
            group_info: {},
            user_info: {},
            me_info: {},
            group_members: [],
            group_files: {},
            group_sub_files: {},
            jin_info: {
                list: [],
                pages: 0,
            },
        },
    })

    // Keep notices out of persisted history, search results and pagination.
    const reactions = createReactionCache(shallowReactive(new Map<string, Reaction[]>()))
    const pokes = createPokeCache(shallowReactive(new Map<string, PagePoke[]>()))
    const pageStart = ref(0)
    function startPokePage() {
        pageStart.value = pokes.sequence()
    }

    let livePoke: string | undefined
    function rememberPoke(selfId: unknown, msg: Record<string, any>) {
        const key = pokes.remember(selfId, msg)
        if (!key) return
        livePoke = key
        void nextTick(() => {
            if (livePoke === key) livePoke = undefined
        })
    }
    function isLivePoke(key: string) {
        return !!key && key === livePoke
    }

    const messageList = ref<any[]>([])
    const recent = createRecentChats(HISTORY_PAGE_SIZE)
    watch(() => [chatInfo.value.show.type, chatInfo.value.show.id] as const, () => {
        recent.leave(messageList.value)
    }, { flush: 'sync' })

    const mergeMsgStack = ref<MergeStackData[]>([])
    const mergeMessageList = ref<any[] | undefined>(undefined)
    const mergeMessageImgList = ref<any[] | undefined>(undefined)

    return {
        chatInfo,
        recent,
        getReactions: reactions.get,
        hasReactions: reactions.has,
        restoreReactions: reactions.restore,
        rememberReaction: reactions.remember,
        startPokePage,
        getPokePageStart: () => pageStart.value,
        rememberPoke,
        getPokes: pokes.get,
        isLivePoke,
        messageList,
        mergeMsgStack,
        mergeMessageList,
        mergeMessageImgList,
    }
})
