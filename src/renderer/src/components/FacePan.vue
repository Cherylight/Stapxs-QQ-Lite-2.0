<!--
 * @FileDescription: 表情面板模板
 * @Author: Stapxs
 * @Date: missing
 * @Version: 1.0
-->

<template>
    <div class="ss-card face-pan">
        <BcTab @selected="loadWebFolderOnSelect">
            <div icon="fa-solid fa-face-laugh-squint">
                <div class="system-face-bar">
                    <template v-if="recentEmojisList.length > 0">
                        <div class="title">
                            <span>{{ $t('最近使用') }}</span>
                        </div>
                        <div class="face">
                            <template
                                v-for="num in recentEmojisList"
                                :key="num">
                                <div>
                                    <EmojiFace
                                        :emoji="Emoji.get(num)"
                                        @click="addBaseFace(num)" />
                                </div>
                            </template>
                        </div>
                    </template>
                    <div class="title">
                        <span>{{ $t('超级表情') }}</span>
                    </div>
                    <div class="face">
                        <template v-for="num in Emoji.superList" :key="num">
                            <div>
                                <EmojiFace
                                    :emoji="Emoji.get(num)"
                                    @click="addBaseFace(num)" />
                            </div>
                        </template>
                    </div>
                    <div class="title">
                        <span>{{ $t('小黄脸表情') }}</span>
                    </div>
                    <div class="face">
                        <template v-for="num in Emoji.normalList" :key="num">
                            <div>
                                <EmojiFace
                                    :emoji="Emoji.get(num)"
                                    @click="addBaseFace(num)" />
                            </div>
                        </template>
                    </div>
                    <div class="title">
                        <span>{{ $t('emoji 表情') }}</span>
                    </div>
                    <div class="face">
                        <div
                            v-for="num in Emoji.emojiList"
                            :key="num">
                            <EmojiFace
                                :emoji="Emoji.get(num)"
                                @click="addBaseFace(num)" />
                        </div>
                    </div>
                </div>
            </div>
            <div icon="fa-solid fa-heart">
                <div class="system-face-bar custom-face-bar" @scroll="stickersScroll">
                    <template v-if="recentCustomFacesList.length > 0">
                        <div class="title">
                            <span>{{ $t('最近使用') }}</span>
                        </div>
                        <div class="face">
                            <span
                                v-for="(url, num) in recentCustomFacesList"
                                :key="num"
                                v-tooltip="customFaceTooltip(url)">
                                <img
                                    loading="lazy"
                                    :src="url"
                                    :alt="'[' + $t('动画表情') + ']'"
                                    @click="addImgFace(url)">
                            </span>
                        </div>
                    </template>
                    <div class="title">
                        <span>{{ $t('收藏的表情') }}</span>
                        <font-awesome-icon
                            :icon="['fas', 'fa-rotate-right']"
                            @click="reloadRoamingStamp" />
                    </div>
                    <div class="face">
                        <div v-if="stickerStore.stickerCache && stickerStore.stickerCache.length <= 0"
                            class="ss-card">
                            <font-awesome-icon :icon="['fas', 'face-dizzy']" />
                            <span>{{ $t('一无所有') }}</span>
                        </div>
                        <template v-else-if="stickerStore.stickerCache && stickerStore.stickerCache.length > 0">
                            <span v-for="(url, index) in stickerStore.stickerCache" :key="'stickers-' + index">
                                <img
                                    v-show="url != 'end'"
                                    v-tooltip="customFaceTooltip(url)"
                                    loading="lazy"
                                    :src="url"
                                    :alt="'[' + $t('动画表情') + ']'"
                                    @click="addImgFace(url)">
                            </span>
                        </template>
                    </div>
                </div>
            </div>
            <div v-if="backend.isDesktop() || isWeb" icon="fa-solid fa-folder-open">
                <div class="system-face-bar custom-face-bar">
                    <template v-if="recentLocalFacesList.length > 0 && !webFolderEditing">
                        <div class="title">
                            <span>{{ $t('最近使用') }}</span>
                        </div>
                        <div class="face">
                            <span v-for="emoji in recentLocalFacesList" :key="emoji.path">
                                <img
                                    v-tooltip="customFaceTooltip(emoji.url)"
                                    loading="lazy"
                                    :src="emoji.url"
                                    :alt="isWeb ? emoji.name : '[' + $t('动画表情') + ']'"
                                    :tabindex="isWeb ? 0 : undefined"
                                    :role="isWeb ? 'button' : undefined"
                                    @click="addLocalEmoji(emoji)"
                                    @keydown.enter.prevent="addLocalEmoji(emoji)"
                                    @keydown.space.prevent="addLocalEmoji(emoji)">
                            </span>
                        </div>
                    </template>
                    <div class="title">
                        <span>{{ $t('本地表情') }}</span>
                        <template v-if="isWeb">
                            <button v-if="emojiFolder" class="web-emoji-action" type="button"
                                :title="$t('设置网络目录')" :aria-label="$t('设置网络目录')"
                                :aria-expanded="webFolderEditing" :disabled="!!webFolderRequest"
                                @click="toggleWebFolderEditor">
                                <font-awesome-icon :icon="['fas', 'fa-folder-plus']" />
                            </button>
                            <button v-if="emojiFolder && !webFolderEditing" class="web-emoji-action" type="button"
                                :title="$t('重新加载')" :aria-label="$t('重新加载')"
                                :disabled="!!webFolderRequest" @click="loadWebFolder(emojiFolder)">
                                <font-awesome-icon :icon="['fas', 'fa-rotate-right']" />
                            </button>
                        </template>
                        <template v-else>
                            <font-awesome-icon
                                :icon="['fas', 'fa-folder-plus']"
                                :title="$t('选择文件夹')"
                                @click="selectLocalEmojiFolder" />
                            <font-awesome-icon
                                v-if="emojiFolder"
                                :icon="['fas', 'fa-rotate-right']"
                                :title="$t('重新加载')"
                                @click="reloadLocalEmojis" />
                        </template>
                    </div>
                    <p v-if="webFolderRequest || webEmojiRequest" class="web-emoji-note" role="status">
                        {{ $t('加载中') }}
                    </p>
                    <p v-else-if="webFolderError" class="web-emoji-note" role="alert">
                        {{ $t(webFolderError) }}
                    </p>
                    <p v-else-if="isWeb && emojiFolder && !webFolderEditing && localEmojis.length === 0"
                        class="web-emoji-note" role="status">
                        {{ $t('暂无图片') }}
                    </p>
                    <form v-if="webFolderEditing" class="web-emoji-form" novalidate
                        @submit.prevent="loadWebFolder(webFolderInput, true)">
                        <label>
                            {{ $t('网络目录地址') }}
                            <input v-model="webFolderInput" class="ss-input" type="url"
                                placeholder="https://example.com/dav/stickers/" autocomplete="off" :spellcheck="false"
                                :disabled="!!webFolderRequest" @input="webFolderError = ''">
                        </label>
                        <p v-if="!webFolderError && !webFolderRequest" class="web-emoji-note">
                            {{ $t('支持 WebDAV 和可浏览的 HTTP(S) 目录') }}
                        </p>
                        <div class="web-emoji-form-actions">
                            <button class="ss-button" type="submit" :disabled="!!webFolderRequest">
                                {{ $t('加载目录') }}
                            </button>
                            <button v-if="emojiFolder" class="ss-button" type="button"
                                :disabled="!!webFolderRequest" @click="clearWebFolder">
                                {{ $t('移除目录') }}
                            </button>
                        </div>
                    </form>
                    <div v-if="!webFolderEditing" class="face">
                        <div v-if="!isWeb && !emojiFolder" class="ss-card">
                            <font-awesome-icon :icon="['fas', 'folder-open']" />
                            <span>{{ $t('选择文件夹') }}</span>
                        </div>
                        <div v-else-if="!isWeb && localEmojis.length === 0" class="ss-card">
                            <font-awesome-icon :icon="['fas', 'face-dizzy']" />
                            <span>{{ $t('暂无图片') }}</span>
                        </div>
                        <template v-else>
                            <span v-for="emoji in localEmojis" :key="emoji.path">
                                <img
                                    v-tooltip="customFaceTooltip(emoji.url)"
                                    loading="lazy"
                                    :src="emoji.url"
                                    :alt="isWeb ? emoji.name : '[' + $t('动画表情') + ']'"
                                    :tabindex="isWeb ? 0 : undefined"
                                    :role="isWeb ? 'button' : undefined"
                                    @click="addLocalEmoji(emoji)"
                                    @keydown.enter.prevent="addLocalEmoji(emoji)"
                                    @keydown.space.prevent="addLocalEmoji(emoji)">
                            </span>
                        </template>
                    </div>
                </div>
            </div>
        </BcTab>
    </div>
</template>

<script setup lang="ts">
import {
    MsgItemElem,
    SQCodeElem,
} from '@renderer/function/elements/information'
import { computed, ComputedRef, onBeforeUnmount, Ref, ref, ShallowRef, shallowRef, watch } from 'vue'
import { Connector } from '@renderer/function/connect'
import { backend } from '@renderer/runtime/backend'
import Option from '@renderer/function/option'
import { PopInfo, PopType } from '@renderer/function/base'
import { Tab as BcTab } from 'vue3-bcui'
import Emoji from '@renderer/function/model/emoji'
import EmojiFace from './EmojiFace.vue'
import { VueCompData } from '@renderer/function/elements/vueComp'
import CustomFaceTooltip from './tooltip/CustomFaceTooltip.vue'
import { useLocalStorage, vTooltip } from '@renderer/function/utils/appUtil'
import { listWebEmojis, parseWebEmojiFolder, readWebEmoji, type EmojiFolderItem } from '@renderer/function/utils/webEmojiFolder'
import app from '@renderer/main'
import { useStickerStore } from '@renderer/state/sticker'
import { useSettingsStore } from '@renderer/state/settings'
import { useAuthStore } from '@renderer/state/auth'
import { useChatStore } from '@renderer/state/chat'

const props = defineProps<{ active: boolean }>()
const isWeb = backend.isWeb()
const popInfo = new PopInfo()
const stickerStore = useStickerStore()
const settingsStore = useSettingsStore()
const authStore = useAuthStore()

const emojiFolder = computed<string | null>(() => {
    const folder = settingsStore.sysConfig[isWeb ? 'web_emoji_folder' : 'local_emoji_folder']
    return typeof folder === 'string' ? folder : null
})
const webFolderInput = ref(emojiFolder.value ?? '')
const webFolderEditing = ref(isWeb && !emojiFolder.value)
const webFolderError = ref('')
const webFolderRequest = shallowRef<AbortController>()
const webEmojiRequest = shallowRef<AbortController>()
let loadedWebFolder: string | undefined

const { recordList: recentEmojisId, showList: recentEmojisList } =
    getRecentEmojiRecord<number>('recent-emojis-id')
const { recordList: recentCustomFacesId, showList: recentCustomFacesList } =
    getRecentEmojiRecord<string>('recent-custom-faces-id')
const { recordList: recentLocalFacesId, showList: _recentLocalFacesList } =
    getRecentEmojiRecord<string>(isWeb ? 'recent-web-faces-id' : 'recent-local-faces-id')

const recentLocalFacesList = computed(()=>{
    const list: EmojiFolderItem[] = []
    for (const path of _recentLocalFacesList.value) {
        const emoji = localEmojis.value.find(e => e.path === path)
        if (!emoji) continue
        list.push(emoji)
    }
    return list
})

const stickerPage = shallowRef(1)
const localEmojis = shallowRef<EmojiFolderItem[]>([])

const emit = defineEmits<{
    addSpecialMsg: [data: SQCodeElem],
    sendMsg: [echo?: string]
}>()

// 加载漫游表情
if (
    stickerStore.stickerCache && stickerStore.stickerCache.length == 0 &&
    authStore.jsonMap.roaming_stamp
) {
    reloadRoamingStamp()
}
// 加载本地表情
if (backend.isDesktop() && emojiFolder.value) {
    reloadLocalEmojis()
}
if (isWeb) {
    const chatStore = useChatStore()
    watch(
        [() => props.active, () => chatStore.chatInfo.show],
        cancelWebEmojiDownload,
        { flush: 'sync' },
    )
    onBeforeUnmount(() => {
        webFolderRequest.value?.abort()
        webFolderRequest.value = undefined
        cancelWebEmojiDownload()
    })
}

function addSpecialMsg(json: MsgItemElem, addText: boolean) {
    emit('addSpecialMsg', {
        addText: addText,
        msgObj: json,
    })
}
function addBaseFace(id: number) {
    recordRecentEmoji(recentEmojisId, id)
    if (id < 5000)
        addSpecialMsg({ type: 'face', id: id }, true)
    else
        addSpecialMsg({ type: 'text', text: Emoji.get(id)!.value }, true)
}

//#region == 漫游表情相关函数 ===========
function reloadRoamingStamp() {
    stickerStore.stickerCache = undefined
    if (authStore.jsonMap.roaming_stamp.pagerType == 'full') {
        // 全量分页，返回所有内容
        Connector.send(
            authStore.jsonMap.roaming_stamp.name,
            { count: 48 },
            'getRoamingStamp_48',
        )
    } else {
        // 默认不分页，返回所有内容
        Connector.send(
            authStore.jsonMap.roaming_stamp.name,
            {},
            'getRoamingStamp',
        )
    }
}
function stickersScroll(e: Event) {
    const target = e.target as HTMLDivElement
    // 如果滚到了底部
    if (
        target.scrollHeight - target.scrollTop <
        target.clientHeight + 0.5
    ) {
        if (stickerStore.stickerCache) {
            if (authStore.jsonMap.roaming_stamp.pagerType == 'full' &&
                stickerStore.stickerCache[stickerStore.stickerCache.length - 1] != 'end') {
                const count = 48 + 48 * stickerPage.value
                // 全量分页，返回所有内容（napcat 行为）
                Connector.send(
                    authStore.jsonMap.roaming_stamp.name,
                    { count: count },
                    'getRoamingStamp_' + count,
                )
                stickerPage.value++
            }
        }
    }
}
function addImgFace(url: string) {
    recordRecentEmoji(recentCustomFacesId, url)
    addSpecialMsg(
        { type: 'image', file: url, subType: 1 },
        true,
    )
    // 直接发送表情
    if(settingsStore.sysConfig.send_face == true) {
        emit('sendMsg')
    }
}
//#endregion

//#region == 本地表情相关函数 ===========
/**
 * 选择文件夹
 */
async function selectLocalEmojiFolder() {
    const { $t } = app.config.globalProperties
    try {
        // 调用后端选择文件夹
        const folderPath = await backend.call(
            undefined,
            'sys:selectFolder',
            true
        )

        if (folderPath) {
            // 保存文件夹路径
            Option.save('local_emoji_folder', folderPath)
            popInfo.add(PopType.INFO, $t('已设置本地表情文件夹'))
            // 重新加载本地表情
            reloadLocalEmojis()
        }
    } catch (error) {
        popInfo.add(PopType.ERR, $t('选择文件夹失败'))
    }
}

/**
 * 重新加载本地表情
 */
async function reloadLocalEmojis() {
    try {
        const folderPath = emojiFolder.value
        if (!folderPath) {
            localEmojis.value = []
            return
        }

        // 调用后端读取文件夹中的图片
        const images = await backend.call(
            undefined,
            'sys:getLocalEmojis',
            true,
            folderPath
        )

        if (images && Array.isArray(images)) {
            // 对于 Tauri，需要使用 convertFileSrc 转换文件路径
            if (backend.type === 'tauri') {
                const { convertFileSrc } = await import('@tauri-apps/api/core')
                localEmojis.value = images.map((img: any) => ({
                    name: img.name,
                    path: img.path,
                    url: convertFileSrc(img.path),
                }))
            } else {
                localEmojis.value = images.map((img: any) => ({
                    name: img.name,
                    path: img.path,
                    url: img.url,
                }))
            }
        } else {
            localEmojis.value = []
        }
    } catch (error) {
        localEmojis.value = []
    }
}

function loadWebFolderOnSelect(index: number) {
    const folder = emojiFolder.value
    if (isWeb && index === 2 && folder && folder !== loadedWebFolder) {
        void loadWebFolder(folder)
    }
}

function toggleWebFolderEditor() {
    webFolderEditing.value = !webFolderEditing.value
    webFolderInput.value = emojiFolder.value ?? ''
    webFolderError.value = ''
}

function clearWebFolder() {
    cancelWebEmojiDownload()
    Option.save('web_emoji_folder', null)
    webFolderInput.value = ''
    webFolderError.value = ''
    loadedWebFolder = undefined
    localEmojis.value = []
    recentLocalFacesId.value = []
}

async function loadWebFolder(address: string, save = false) {
    if (webFolderRequest.value) return
    const folder = parseWebEmojiFolder(address)
    if (!folder) {
        webFolderError.value = '请输入有效的 HTTP(S) 目录地址'
        return
    }

    const request = new AbortController()
    webFolderRequest.value = request
    webFolderError.value = ''
    const timeout = setTimeout(() => request.abort(), 15000)
    try {
        const images = await listWebEmojis(folder, request.signal)
        if (webFolderRequest.value !== request) return
        if (save) {
            cancelWebEmojiDownload()
            Option.save('web_emoji_folder', folder.href)
            webFolderEditing.value = false
        }
        localEmojis.value = images
        loadedWebFolder = folder.href
    } catch {
        if (webFolderRequest.value === request) {
            webFolderError.value = '无法加载网络目录，请检查目录权限和跨域设置'
        }
    } finally {
        clearTimeout(timeout)
        if (webFolderRequest.value === request) webFolderRequest.value = undefined
    }
}

function cancelWebEmojiDownload() {
    webEmojiRequest.value?.abort()
    webEmojiRequest.value = undefined
}

/**
 * 读取表情图片并添加到消息
 */
async function addLocalEmoji(emoji: EmojiFolderItem) {
    let request: AbortController | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    if (isWeb) {
        if (!props.active || webEmojiRequest.value) return
        request = new AbortController()
        webEmojiRequest.value = request
        timeout = setTimeout(() => request?.abort(), 15000)
    }

    try {
        let base64String: string
        if (request) {
            base64String = await readWebEmoji(emoji.url, request.signal)
            if (webEmojiRequest.value !== request) return
            request.signal.throwIfAborted()
        } else {
            base64String = await backend.call(undefined, 'sys:readFileAsBase64', true, emoji.path)
        }

        recordRecentEmoji(recentLocalFacesId, emoji.path)

        // 发送 base64 格式的图片
        addSpecialMsg(
            { type: 'image', file: 'base64://' + base64String, subType: 1 },
            true,
        )
        // 如果设置了直接发送表情
        if(settingsStore.sysConfig.send_face == true) {
            emit('sendMsg')
        }
    } catch {
        if (request && webEmojiRequest.value !== request) return
        const { $t } = app.config.globalProperties
        popInfo.add(PopType.ERR, $t('添加本地表情失败'))
    } finally {
        clearTimeout(timeout)
        if (request && webEmojiRequest.value === request) webEmojiRequest.value = undefined
    }
}
//#endregion

//#region == 最近表情相关函数 ===========
function getRecentEmojiRecord<T>(storeId: string): {
    recordList: Ref<T[]>
    showList: ComputedRef<T[]>
} {
    const recordList = useLocalStorage<T[]>(storeId, [])
    const showList = computed(() => {
        if (settingsStore.sysConfig.record_recent_emoji === 'none') {
            return []
        } else if (settingsStore.sysConfig.record_recent_emoji === 'order') {
            return recordList.value.slice(0, 30)
        } else {
            const timesMap = new Map<T, number>()
            for (const id of recordList.value) {
                timesMap.set(id, (timesMap.get(id) || 0) + 1)
            }
            return Array.from(timesMap.entries())
                .sort((a, b) => b[1] - a[1])
                .map((entry) => entry[0])
                .slice(0, 30)
        }
    })

    return {
        recordList,
        showList,
    }
}

function recordRecentEmoji<T>(recordList: ShallowRef<T[]>, id: T) {
    if (settingsStore.sysConfig.record_recent_emoji === 'none') return
    let limit: number
    switch (settingsStore.sysConfig.record_recent_emoji) {
        case 'order':
            limit = 30
            break
        case '100times':
            limit = 100
            break
        case '500times':
            limit = 500
            break
        default:
            throw new Error('Invalid recent emoji record setting')
    }
    const list = recordList.value
    if (settingsStore.sysConfig.record_recent_emoji === 'order') {
        const index = list.indexOf(id)
        if (index !== -1) {
            list.splice(index, 1)
        }
    }
    list.unshift(id)
    if (list.length > limit) {
        list.pop()
    }
    recordList.value = list
}
//#endregion

function customFaceTooltip(url: string): VueCompData<typeof CustomFaceTooltip> {
    return {
        comp: CustomFaceTooltip,
        props: { url }
    }
}
</script>

<style scoped>
.web-emoji-action {
    background: transparent;
    color: var(--color-font-2);
    height: 28px;
    margin-left: 4px;
    padding: 0 6px;
}

.web-emoji-action:focus-visible,
.web-emoji-form :focus-visible,
.face img[role="button"]:focus-visible {
    outline: 2px solid var(--color-main);
}

.web-emoji-form {
    margin: 4px 10px 0;
    font-size: 0.85rem;
    color: var(--color-font-2);
}

.web-emoji-form .ss-input {
    display: block;
    box-sizing: border-box;
    width: 100%;
    margin-top: 4px;
    background: var(--color-card-2);
}

.web-emoji-form-actions {
    display: flex;
    gap: 6px;
}

.web-emoji-note {
    margin: 6px 10px;
    font-size: 0.8rem;
    color: var(--color-font-2);
}

.web-emoji-form .web-emoji-note {
    margin-inline: 0;
}
</style>
