<!--
 * @FileDescription: 表情面板模板
 * @Author: Stapxs
 * @Date: missing
 * @Version: 1.0
-->

<template>
    <div class="ss-card face-pan">
        <BcTab v-if="opened" @selected="loadFolderOnSelect">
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
                            <StickerThumb v-for="url in recentCustomFacesList" :key="url"
                                v-tooltip="customFaceTooltip(url)"
                                :images="stickerStore.roamingImages" :url="url"
                                :alt="'[' + $t('动画表情') + ']'"
                                @click="addImgFace(url)" />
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
                            <StickerThumb v-for="url in stickerStore.stickerCache" :key="url"
                                v-tooltip="customFaceTooltip(url)"
                                :images="stickerStore.roamingImages" :url="url"
                                :alt="'[' + $t('动画表情') + ']'"
                                @click="addImgFace(url)" />
                        </template>
                    </div>
                </div>
            </div>
            <div v-if="backend.isDesktop() || isWeb" icon="fa-solid fa-folder-open">
                <div class="system-face-bar custom-face-bar" @scroll="localScroll">
                    <template v-if="recentLocalFacesList.length > 0 && !webFolderEditing">
                        <div class="title">
                            <span>{{ $t('最近使用') }}</span>
                        </div>
                        <div class="face">
                            <StickerThumb v-for="emoji in recentLocalFacesList" :key="emoji.path"
                                v-tooltip="() => customFaceTooltip(isWeb ? stickerStore.webSession?.preview(emoji.url) ?? '' : emoji.url)"
                                :session="stickerStore.webSession" @image-error="webImageError"
                                :images="stickerStore.localImages" :url="emoji.url"
                                :alt="isWeb ? emoji.name : '[' + $t('动画表情') + ']'"
                                :tabindex="isWeb ? 0 : undefined"
                                :role="isWeb ? 'button' : undefined"
                                @click="addLocalEmoji(emoji)"
                                @keydown.enter.prevent="addLocalEmoji(emoji)"
                                @keydown.space.prevent="addLocalEmoji(emoji)" />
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
                                :disabled="!!webFolderRequest" @input="resetWebLogin">
                        </label>
                        <div class="web-emoji-login">
                            <label>
                                {{ $t('用户名') }}
                                <input v-model="webUsername" class="ss-input" autocomplete="off"
                                    autocapitalize="none" :spellcheck="false" :disabled="!!webFolderRequest">
                            </label>
                            <label>
                                {{ $t('密码') }}
                                <input v-model="webPassword" class="ss-input" type="password"
                                    autocomplete="off" :disabled="!!webFolderRequest">
                            </label>
                        </div>
                        <label class="web-emoji-remember">
                            <input v-model="rememberWebLogin" type="checkbox"
                                :disabled="!!webFolderRequest || !webUsername">
                            {{ $t('记住密码') }}
                        </label>
                        <p v-if="webUsername && webFolderInput.trim().startsWith('http:')" class="web-emoji-note">
                            {{ $t('HTTP 会明文传输凭据，建议使用 HTTPS') }}
                        </p>
                        <p v-else-if="!webFolderError && !webFolderRequest" class="web-emoji-note">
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
                            <StickerThumb v-for="emoji in stickerStore.visibleLocalEmojis" :key="emoji.path"
                                v-tooltip="() => customFaceTooltip(isWeb ? stickerStore.webSession?.preview(emoji.url) ?? '' : emoji.url)"
                                :session="stickerStore.webSession" @image-error="webImageError"
                                :images="stickerStore.localImages" :url="emoji.url"
                                :alt="isWeb ? emoji.name : '[' + $t('动画表情') + ']'"
                                :tabindex="isWeb ? 0 : undefined"
                                :role="isWeb ? 'button' : undefined"
                                @click="addLocalEmoji(emoji)"
                                @keydown.enter.prevent="addLocalEmoji(emoji)"
                                @keydown.space.prevent="addLocalEmoji(emoji)" />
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
import {
    listWebEmojis, parseWebEmojiFolder, webEmojiSession, WebEmojiAuthError, type EmojiFolderItem,
} from '@renderer/function/utils/webEmojiFolder'
import {
    forgetWebEmojiLogin, saveWebEmojiLogin, savedWebEmojiLogin,
} from '@renderer/function/utils/webEmojiCredentials'
import app from '@renderer/main'
import StickerThumb from './StickerThumb.vue'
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
const webUsername = ref('')
const webPassword = ref('')
const rememberWebLogin = ref(false)
const webFolderRequest = shallowRef<AbortController>()
const webEmojiRequest = shallowRef<AbortController>()
const localEmojis = computed(() => stickerStore.localEmojis)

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

const emit = defineEmits<{
    addSpecialMsg: [data: SQCodeElem],
    sendMsg: [echo?: string]
}>()

// 首次展开才创建面板；关闭只隐藏，跨会话复用页面缓存。
const opened = ref(false)
watch(() => props.active, active => {
    if (!active) return
    opened.value = true
    if (!stickerStore.stickerCache) {
        void requestStickers()
    }
}, { immediate: true })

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
    stickerStore.clearRoaming()
    void requestStickers()
}

async function requestStickers() {
    const api = authStore.jsonMap?.roaming_stamp
    if (!api) return
    const paged = api.pagerType === 'full'
    try {
        await stickerStore.loadRoaming(async count => {
            const { data } = await Connector.callRawApi(api.name, paged ? { count } : {})
            if (!Array.isArray(data)) throw new Error('Invalid sticker list')
            return api.reverse ? data.reverse() : data
        }, paged)
    } catch {
        popInfo.add(PopType.ERR, app.config.globalProperties.$t('加载失败'))
    }
}

function atBottom(e: Event) {
    const target = e.currentTarget as HTMLElement
    return target.scrollHeight - target.scrollTop <= target.clientHeight + 1
}

function stickersScroll(e: Event) {
    if (atBottom(e)) void requestStickers()
}

function localScroll(e: Event) {
    if (!webFolderEditing.value && atBottom(e)) stickerStore.showMoreLocal()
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
            stickerStore.setFolder()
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
    const folder = emojiFolder.value
    if (!folder) return
    const current = stickerStore.localImages
    try {
        const images = await backend.call(undefined, 'sys:getLocalEmojis', true, folder)
        if (!Array.isArray(images)) return
        const convert = backend.type === 'tauri' ? (await import('@tauri-apps/api/core')).convertFileSrc : null
        if (folder !== emojiFolder.value || current !== stickerStore.localImages) return
        stickerStore.setFolder(folder, convert
            ? images.map(img => ({ ...img, url: convert(img.path) }))
            : images)
    } catch {
        popInfo.add(PopType.ERR, app.config.globalProperties.$t('加载失败'))
    }
}

function loadFolderOnSelect(index: number) {
    const folder = emojiFolder.value
    if (index !== 2 || !folder || folder === stickerStore.folder) return
    if (isWeb) void loadWebFolder(folder)
    else void reloadLocalEmojis()
}

function resetWebLogin() {
    webUsername.value = ''
    webPassword.value = ''
    rememberWebLogin.value = false
    webFolderError.value = ''
}

function toggleWebFolderEditor() {
    resetWebLogin()
    webFolderEditing.value = !webFolderEditing.value
    webFolderInput.value = emojiFolder.value ?? ''
    if (webFolderEditing.value && stickerStore.folder === emojiFolder.value) {
        const session = stickerStore.webSession
        const login = session?.login()
        webUsername.value = login?.username ?? ''
        webPassword.value = login?.password ?? ''
        rememberWebLogin.value = session?.remembered ?? false
    }
}

function clearWebFolder() {
    cancelWebEmojiDownload()
    forgetWebEmojiLogin(String(authStore.loginInfo.uin))
    resetWebLogin()
    Option.save('web_emoji_folder', null)
    webFolderInput.value = ''
    stickerStore.setFolder()
    recentLocalFacesId.value = []
}

function webImageError(error: unknown) {
    if (error instanceof WebEmojiAuthError) {
        if (!webFolderEditing.value) toggleWebFolderEditor()
        webFolderError.value = '认证失败，请检查用户名、密码和目录权限'
    } else {
        webFolderError.value = '无法加载网络目录，请检查目录权限和跨域设置'
    }
}

async function loadWebFolder(address: string, save = false) {
    if (webFolderRequest.value) return
    const folder = parseWebEmojiFolder(address)
    if (!folder) {
        webFolderError.value = '请输入有效的 HTTP(S) 目录地址'
        return
    }
    if (save && ((!webUsername.value && webPassword.value) || webUsername.value.includes(':'))) {
        webFolderError.value = '请输入有效的用户名'
        return
    }

    const account = String(authStore.loginInfo.uin)
    const cache = stickerStore.localImages
    const request = new AbortController()
    webFolderRequest.value = request
    webFolderError.value = ''
    const timeout = setTimeout(() => request.abort(), 15000)
    try {
        const session = stickerStore.folder === folder.href ? stickerStore.webSession : undefined
        const login = save
            ? (webUsername.value ? { username: webUsername.value, password: webPassword.value } : undefined)
            : (session ? session.login() : await savedWebEmojiLogin(account, folder.href))
        if (cache !== stickerStore.localImages) return
        request.signal.throwIfAborted()
        let remembered = save ? !!login && rememberWebLogin.value : (session?.remembered ?? !!login)
        const images = await listWebEmojis(folder, request.signal, login)
        if (webFolderRequest.value !== request || cache !== stickerStore.localImages) return
        if (save) {
            cancelWebEmojiDownload()
            Option.save('web_emoji_folder', folder.href)
            webFolderEditing.value = false
            resetWebLogin()
            try {
                forgetWebEmojiLogin(account)
                if (remembered && login) await saveWebEmojiLogin(account, folder.href, login)
            } catch {
                remembered = false
                webFolderError.value = '无法保存凭据，仅在本次页面中使用'
            }
            if (cache !== stickerStore.localImages) return
        }
        stickerStore.setFolder(folder.href, images, webEmojiSession(images, login, remembered))
    } catch (error) {
        if (webFolderRequest.value === request && cache === stickerStore.localImages) {
            if (!webFolderEditing.value) toggleWebFolderEditor()
            webImageError(error)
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
    if (isWeb) {
        if (!props.active || webEmojiRequest.value) return
        request = new AbortController()
        webEmojiRequest.value = request
    }

    try {
        let base64String: string
        if (request) {
            const session = stickerStore.webSession
            if (!session) return
            const dataUrl = await session.read(emoji.url)
            base64String = dataUrl.slice(dataUrl.indexOf(',') + 1)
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
    } catch (error) {
        if (request && webEmojiRequest.value !== request) return
        if (error instanceof WebEmojiAuthError) return webImageError(error)
        const { $t } = app.config.globalProperties
        popInfo.add(PopType.ERR, $t('添加本地表情失败'))
    } finally {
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
.face span[role="button"]:focus-visible {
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

.web-emoji-login {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin-top: 6px;
}

.web-emoji-remember {
    display: flex;
    gap: 5px;
    align-items: center;
    margin-top: 6px;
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
