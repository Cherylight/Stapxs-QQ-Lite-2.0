<!--
 * @FileDescription: 消息模板
 * @Author: Stapxs
 * @Date:
 *      2022/08/03
 *      2022/12/12
 * @Version:
 *      1.0 - 初始版本
 *      1.5 - 重构为 ts 版本，代码格式优化
-->

<template>
    <div :id="(idPrefix ?? 'chat-') + data.message_id"
        ref="msgMain"
        data-chat-touch-menu
        v-menu.prevent="event => $emit('showMenu', event, data)"
        :class="[
            'message', type ?? '',
            { 'revoke': data.revoke },
            { 'revoked': data.revoked },
            { 'me': isMe && type != 'body' },
            { 'selected': selected },
            { 'right': settingsStore.sysConfig.opt_ind_message === true && type != 'body' },
            { 'body-only': type == 'body' }
        ]"
        :data-raw="getMsgRawTxt(data)"
        :data-sender="data.sender.user_id"
        :data-time="data.time"
        @mouseleave="hiddenUserInfo">
        <template v-if="type != 'body'">
            <img data-chat-touch-menu v-menu.prevent="event => $emit('showMenu', event, data)"
                v-user-tooltip="() => getUserById(data.sender.user_id)"
                name="avatar"
                :src="getUserAvatar(data.sender.user_id, chatStore.chatInfo.show.type === 'user' ? authStore.jsonMap : undefined)"
                :alt="data.sender.card ? data.sender.card : data.sender.nickname"
                @dblclick="sendPoke">
            <div v-if="data.fake_msg == true"
                :class="'sending left' + (isMe ? ' me' : '')">
                <font-awesome-icon :icon="['fas', 'spinner']" />
            </div>
        </template>
        <div :class="msgBodyClass">
            <header v-if="type != 'body'">
                <template v-if="chatStore.chatInfo.show.type == 'group'">
                    <span v-if="senderInfo && isRobot(senderInfo.user_id)" class="robot">{{ $t('机器人') }}</span>
                    <span v-if="senderInfo?.role == 'owner'" class="owner">{{ $t('群主') }}</span>
                    <span v-else-if="senderInfo?.role == 'admin'" class="admin">{{ $t('管理员') }}</span>
                    <span v-if="senderInfo?.title && senderInfo?.title != ''">{{ senderInfo?.title.replace(/[\u202A-\u202E\u2066-\u2069]/g, '') }}</span>
                </template>
                <span v-if="isDev && data._from_local_db" class="dev-local-tag">
                    {{ $t('本地') }}
                </span>
                <a v-if="data.sender.card || data.sender.nickname">
                    {{ data.sender.card ? data.sender.card : data.sender.nickname }}
                </a>
                <a v-else>
                    {{ isMe ? authStore.loginInfo.nickname : chatStore.chatInfo.show.name }}
                </a>
                <span v-if="data.revoked" class="revoked" :title="revokedTip">
                    {{ $t('消息已撤回') }}
                </span>
                <a v-if="selected" class="time">
                    {{ Intl.DateTimeFormat(trueLang, {
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                        hour: 'numeric',
                        minute: 'numeric',
                        second: 'numeric',
                    }).format(getViewTime(getViewTime(data.time))) }}
                </a>
            </header>
            <div v-move="moveOptions"
                data-chat-touch-move
                :data-chat-touch-reply="type === undefined ? '' : undefined"
                @v-move-left.prevent="$emit('leftMove', data)"
                @v-move-right.prevent="$emit('rightMove', data)">
                <!-- 消息体 -->
                <template v-if="data.message.length === 0">
                    <span class="msg-text" style="opacity: 0.5">{{ $t('空消息') }}</span>
                </template>
                <!-- 超级表情 -->
                <template v-else-if="isSuperFaceMsg()">
                    <div class="msg-img face lottie-face alone">
                        <LazyLottie
                            :animation-link="Emoji.get(Number(data.message[0].id))!.superValue!"
                            :title="Emoji.get(Number(data.message[0].id))!.description" />
                    </div>
                </template>
                <template v-else-if="!hasCard()">
                    <div v-for="(item, index) in data.message"
                        :key="getSegmentRenderKey(stableMessageKey, data.message, Number(index))"
                        :class="View.isMsgInline(item.type) ? 'msg-inline' : ''">
                        <div v-if="item.type === undefined" />
                        <span v-else-if="isDebugMsg" class="msg-text">{{ item }}</span>
                        <template v-else-if="item.type == 'text'">
                            <div v-if="hasMarkdown()" class="msg-md-title" />
                            <span v-else v-show="item.text !== ''"
                                class="msg-text" @click="textClick" v-html="textIndex[index]" />
                        </template>
                        <div v-else-if="item.type == 'markdown'" v-once
                            :id="getMdHTML(item.content, 'msg-md-' + data.message_id)"
                            class="msg-md" />
                        <img v-else-if="item.type == 'image' && item.file == 'marketface'"
                            :class=" imgStyle(data.message.length, Number(index), true) + ' msg-mface'"
                            :src="item.url"
                            :alt="item.summary"
                            @load="imageLoaded"
                            @error="imgLoadFail">
                        <img v-else-if="item.type == 'mface'"
                            :class=" imgStyle(data.message.length, Number(index), true) + ' msg-mface'"
                            :src="item.url"
                            :alt="item.summary"
                            @load="imageLoaded"
                            @error="imgLoadFail">
                        <template v-else-if="item.type == 'image'">
                            <button v-show="shouldShowImagePlaceholder(item, Number(index))"
                                data-chat-touch-media
                                type="button"
                                :title="$t('点击加载图片')"
                                :class="imgStyle(data.message.length, Number(index), isImageFace(item)) + ' msg-img-placeholder'"
                                @click="loadImage(item, Number(index))">
                                <font-awesome-icon
                                    :icon="['fas', imageLoading(getImageKey(Number(index), item.url)) ? 'spinner' : 'image']"
                                    :spin="imageLoading(getImageKey(Number(index), item.url))" />
                                <span>
                                    {{ imageLoading(getImageKey(Number(index), item.url)) ? $t('加载中') : $t('点击加载图片') }}
                                </span>
                            </button>
                            <div v-if="!shouldShowImagePlaceholder(item, Number(index)) &&
                                (!getDisplayImgSrc(item, Number(index)) || failedImageSources[getImageIdentity(Number(index))] === getDisplayImgSrc(item, Number(index)))"
                                class="msg-image-load-failure">
                                <font-awesome-icon :icon="['fas', 'image']" />
                                <span>{{ $t('加载图片失败') }}</span>
                                <button v-if="isTauriHistoryAvailable()" type="button"
                                    :disabled="imageLoading(getImageKey(Number(index), item.url))"
                                    @click="retryHistoryImage(item, Number(index))">
                                    {{ $t('点击加载图片') }}
                                </button>
                                <a v-else :href="getImgSrc(item.url, Number(index))" target="_blank" rel="noopener noreferrer">{{ $t('预览图片') }}</a>
                            </div>
                            <button v-else-if="!shouldShowImagePlaceholder(item, Number(index))"
                                data-chat-touch-media
                                type="button"
                                class="msg-image-preview"
                                :aria-label="item.summary || $t('预览图片')"
                                @click="imgClick(item)">
                                <img :title="item.summary || $t('预览图片')"
                                    :alt="$t('图片')"
                                    :class="[
                                        imgStyle(data.message.length, Number(index), isImageFace(item)),
                                        {
                                            'long-img': imageLayoutStates[getImageIdentity(Number(index))]?.long,
                                            'light': imageLayoutStates[getImageIdentity(Number(index))]?.light,
                                        },
                                    ]"
                                    :style="imageLayoutStates[getImageIdentity(Number(index))]?.width ? { '--width': imageLayoutStates[getImageIdentity(Number(index))].width } : undefined"
                                    :src="getDisplayImgSrc(item, Number(index))"
                                    data-type="image"
                                    @load="imageLoaded($event, getImageIdentity(Number(index)))"
                                    @error="messageImageFailed(item, Number(index), $event)">
                            </button>
                        </template>
                        <template v-else-if="item.type == 'face'">
                            <EmojiFace :emoji="Emoji.get(Number(item.id))" class="msg-face" />
                        </template>
                        <span v-else-if="item.type == 'bface'"
                            style="font-style: italic; opacity: 0.7">
                            [ {{ $t('图片') }}：{{ item.text }} ]
                        </span>
                        <div v-else-if="item.type == 'at'"
                            :class="getAtClass(item.qq)">
                            <a v-user-tooltip="() => getAtMember(item.qq)"
                                :data-id="item.qq"
                                :data-group="data.group_id">
                                {{ getAtName(item) }}
                            </a>
                        </div>
                        <div
                            v-else-if="item.type == 'file'" :class="'msg-file' + (isMe ? ' me' : '')">
                            <div>
                                <div>
                                    <a>
                                        <font-awesome-icon :icon="['fas', 'file']" />
                                        {{ chatStore.chatInfo.show.type == 'group' ? $t('群文件') : $t('离线文件') }}
                                    </a>
                                    <p>{{ loadFileBase(item, getFileItemName(item), data.message_id, Number(index)) }}</p>
                                </div>
                                <i>{{ getSizeFromBytes(item.size ?? item.file_size) }}</i>
                            </div>
                            <div>
                                <font-awesome-icon
                                    :icon="['fas', 'angle-down']"
                                    @click="downloadFile(item, data.message_id)" />
                            </div>
                            <div v-if="shouldShowFileView(item, Number(index))"
                                class="file-view">
                                <img v-if="fileView?.url && ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'].includes(String(fileView.ext || '').toLowerCase())"
                                    :src="fileView.url">
                                <button v-else-if="shouldShowFileVideoPlaceholder(item, Number(index))"
                                    type="button"
                                    :title="$t('点击加载视频')"
                                    class="msg-img-placeholder msg-video-placeholder file-video-placeholder"
                                    @click="loadFileVideo(item, Number(index))">
                                    <font-awesome-icon
                                        :icon="['fas', isFileVideoPending(item, Number(index)) ? 'spinner' : 'video']"
                                        :spin="isFileVideoPending(item, Number(index))" />
                                    <span>
                                        {{ isFileVideoPending(item, Number(index)) ? $t('加载中') : $t('点击加载视频') }}
                                    </span>
                                </button>
                                <InlineVideo v-else-if="isFileViewVideo(fileView)"
                                    :key="fileView.url"
                                    :src="fileView.url"
                                    :ext="String(fileView.ext).trim().toLowerCase()" />
                                <span v-else-if="fileView?.url && ['txt', 'md'].includes(String(fileView.ext || '').toLowerCase()) && (item.size ?? item.file_size) < 2000000" class="txt">
                                    <a>&gt; {{ getFileItemName(item) }} - {{ $t('文件预览') }}</a>
                                    {{ getTxtUrl(fileView) }}{{ fileView.txt }}
                                </span>
                            </div>
                        </div>
                        <template v-else-if="item.type == 'video'">
                            <button v-if="shouldShowVideoPlaceholder(item, Number(index))"
                                type="button"
                                :title="$t('点击加载视频')"
                                :class="imgStyle(data.message.length, Number(index), false) + ' msg-img-placeholder msg-video-placeholder'"
                                @click="loadVideo(item, Number(index))">
                                <font-awesome-icon :icon="['fas', 'video']" />
                                <span>{{ $t('点击加载视频') }}</span>
                            </button>
                            <div v-else
                                class="msg-video">
                                <InlineVideo :key="item.url" :src="item.url" ext="mp4" />
                            </div>
                        </template>
                        <template v-else-if="item.type == 'record'">
                            <VoiceMsg
                                :item="item"
                                :message-id="String(data.message_id)"
                                :is-me="isMe" />
                        </template>
                        <template v-else-if="item.type == 'forward'">
                            <div class="msg-raw-forward"
                                @click="openMerge(item)">
                                <span>{{ $t('合并转发消息') }}</span>
                                <div class="forward-msg">
                                    <template v-if="item.content && item.content.length > 0">
                                        <div v-for="(i, indexItem) in item.content.slice(0, 3)"
                                            :key="'raw-forward-' + indexItem">
                                            {{ i.sender.nickname }}:
                                            <span v-for="(msg, msgIndex) in i.message"
                                                :key="'raw-forward-item-' + msgIndex">
                                                <span v-if="msg.type == 'text'">
                                                    {{ msg.text }}
                                                </span>
                                                <span v-else-if="msg.type == 'image'">
                                                    [{{ $t('图片') }}]
                                                </span>
                                                <span v-else-if="msg.type == 'face' || msg.type == 'bface'">
                                                    [{{ $t('表情') }}]
                                                </span>
                                                <span v-else-if="msg.type == 'file'">
                                                    [{{ $t('文件') }}]{{ msg.data.file }}
                                                </span>
                                                <span v-else-if="msg.type == 'video'">
                                                    [{{ $t('视频') }}]
                                                </span>
                                                <span v-else-if="msg.type == 'record'">
                                                    [{{ $t('语音') }}]
                                                </span>
                                                <span v-else-if="msg.type == 'forward'">
                                                    [{{ $t('聊天记录') }}]
                                                </span>
                                                <span v-else-if="msg.type == 'reply'">
                                                    <!--原版QQ此处不做处理-->
                                                </span>
                                                <span v-else>
                                                    [{{ $t('不支持的消息') }}]
                                                </span>
                                            </span>
                                        </div>
                                    </template>
                                    <div v-else>
                                        {{ $t('加载失败') }}
                                    </div>
                                </div>
                                <div>
                                    <span v-if="item.content !== undefined">
                                        {{ $t('查看 {count} 条转发消息', { count: item.content.length }) }}
                                    </span>
                                    <span v-else>
                                        {{ $t('聊天记录') }}
                                    </span>
                                </div>
                            </div>
                        </template>
                        <template v-else-if="item.type == 'reply'">
                            <QuotePreview v-if="type != 'body'" :message-id="item.id"
                                :source-id="data.message_id" :is-me="isMe && type != 'merge'"
                                :remote="type != 'merge'"
                                @scroll-to-msg="$emit('scrollToMsg', $event)" />
                        </template>
                        <div v-else-if="item.type == 'poke'" v-once :class="showPock()">
                            <font-awesome-icon class="poke-hand" style="margin-right: 5px;" :icon="['fas', 'fa-hand-point-up']" />
                            {{ $t('戳了戳你') }}
                        </div>
                        <span v-else class="msg-unknown">{{ '( ' + $t('不支持的消息') + ': ' + item.type + ' )' }}</span>
                    </div>
                </template>
                <template v-else>
                    <JsonSegComp v-if="data.message.at(0)!.type === 'json'"
                        :data="data.message.at(0)!.data" />
                    <XmlSegComp v-else :id="data.message_id" :item="data.message.at(0)!.data" />
                </template>
                <!-- 链接预览框 -->
                <div v-if="!isDebugMsg && !settingsStore.sysConfig.close_link_preview && pageViewInfo && Object.keys(pageViewInfo).length > 0"
                    :class="'msg-link-view ' + linkViewStyle">
                    <template v-if="pageViewInfo.type == undefined">
                        <div :class="'bar' + (isMe ? ' me' : '')" />
                        <div>
                            <img v-if="pageViewInfo.img !== undefined"
                                :id="data.message_id + '-linkview-img'"
                                alt="预览图片"
                                title="查看图片"
                                :src="pageViewInfo.img"
                                @load="linkViewPicFin"
                                @error="linkViewPicErr"
                                @click="preImgClick(pageViewInfo.img)">
                            <div class="body">
                                <p v-show="pageViewInfo.site">
                                    {{ pageViewInfo.site }}
                                </p>
                                <span :href="pageViewInfo.url">{{
                                    pageViewInfo.title
                                }}</span>
                                <span>{{ pageViewInfo.desc }}</span>
                            </div>
                        </div>
                    </template>
                    <template v-else>
                        <!-- 特殊 URL 的预览 -->
                        <div v-if="pageViewInfo.type == 'bilibili'"
                            class="link-view-bilibili"
                            @click="openLink(pageViewInfo.url)">
                            <div class="user">
                                <img :src="backend.proxyUrl(pageViewInfo.data.owner.face)">
                                <span>{{ pageViewInfo.data.owner.name }}</span>
                                <a>{{ Intl.DateTimeFormat(trueLang, {
                                    year: 'numeric',
                                    month: 'numeric',
                                    day: 'numeric',
                                    hour: 'numeric',
                                    minute: 'numeric'
                                }).format(getViewTime(pageViewInfo.data.public)) }}</a>
                            </div>
                            <img :src="backend.proxyUrl(pageViewInfo.data.pic)">
                            <span>{{ pageViewInfo.data.title }}</span>
                            <a>{{ pageViewInfo.data.desc }}</a>
                            <div class="data">
                                <font-awesome-icon :icon="['fas', 'play']" />
                                {{ pageViewInfo.data.stat.view }}
                                <font-awesome-icon :icon="['fas', 'coins']" />
                                {{ pageViewInfo.data.stat.coin }}
                                <font-awesome-icon :icon="['fas', 'star']" />
                                {{ pageViewInfo.data.stat.favorite }}
                                <font-awesome-icon :icon="['fas', 'thumbs-up']" />
                                {{ pageViewInfo.data.stat.like }}
                            </div>
                        </div>
                        <div v-else-if="pageViewInfo.type == 'music163'" style="width: 100%;">
                            <div class="link-view-music163">
                                <div>
                                    <a>{{ pageViewInfo.data.info.name }}
                                        <a v-if="pageViewInfo.data.info.free != null">{{ $t('（试听）') }}</a>
                                    </a>
                                    <span>{{ pageViewInfo.data.info.author.join('/') }}</span>
                                </div>
                                <img :src="pageViewInfo.data.cover">
                                <font-awesome-icon
                                    :icon="['fas', 'play']"
                                    :class="{ light: pageViewInfo.data.cover_light }"
                                    @click="sendPlay({
                                        title: pageViewInfo.data.info.name,
                                        author: pageViewInfo.data.info.author,
                                        url: pageViewInfo.data.play_link,
                                        type: 'music163',
                                        cover: pageViewInfo.data.cover,
                                        free: pageViewInfo.data.info.free,
                                        time: pageViewInfo.data.info.time,
                                        data: pageViewInfo.data.id,
                                    })" />
                            </div>
                        </div>
                    </template>
                </div>
            </div>
        </div>
        <div v-if="data.fake_msg == true"
            :class="'sending right' + (isMe ? ' me' : '')">
            <font-awesome-icon :icon="['fas', 'spinner']" />
        </div>
        <div v-if="reactions.length"
            :class="['emoji-like', { me: isMe }]">
            <TransitionGroup name="emoji-like" tag="div" class="emoji-like-body">
                <button v-for="reaction in reactions" :key="reaction.id"
                    type="button"
                    :disabled="!canRespond"
                    :aria-pressed="reaction.mine"
                    :title="reaction.mine ? $t('取消') : undefined"
                    :class="{ 'me-send': reaction.mine }"
                    @click.stop="emit('respond', reaction.id)">
                    <EmojiFace :emoji="Emoji.get(reaction.id)" />
                    <span>{{ reaction.count }}</span>
                </button>
            </TransitionGroup>
        </div>
        <code style="display: none">{{ data.raw_message }}</code>
    </div>
</template>

<script setup lang="ts">
import { getUserAvatar } from '@renderer/function/utils/userAvatar'
import Option from '@renderer/function/option'
import markdownit from 'markdown-it'

import { MsgBodyFuns as ViewFuns } from '@renderer/function/model/msg-body'
import { computed, watch, onMounted, onBeforeUnmount, nextTick, provide, inject, useTemplateRef, ref, toRaw } from 'vue'
import { Connector } from '@renderer/function/connect'
import { useSettingsStore } from '@renderer/state/settings'
import { Logger, LogType, PopInfo, PopType } from '@renderer/function/base'
import { StringifyOptions } from 'querystring'
import { getMsgRawTxt, isImageFace, pokeAnime } from '@renderer/function/utils/msgUtil'
import {
    getFileExtension,
    getFileItemName,
    getVideoLoadKey,
    isVideoFileExt,
    isVideoFileItem,
    shouldAutoFetchFilePreview,
    shouldDeferVideoLoad,
} from '@renderer/function/utils/videoLoad'
import {
    isRobot,
    openLink,
    sendStatEvent,
	vMenu,
	vMove,
	VMoveOptions,
} from '@renderer/function/utils/appUtil'
import { vUserTooltip } from '@renderer/function/tooltip'
import {
    getForegroundToneGridFromImageUrl,
    getSizeFromBytes,
    getTrueLang,
    getViewTime } from '@renderer/function/utils/systemUtil'
import { linkView } from '@renderer/function/utils/linkViewUtil'
import { MenuEventData, MergeStackData } from '@renderer/function/elements/information'
import { backend } from '@renderer/runtime/backend'
import { i18n } from '@renderer/main'
import { useUIStore } from '@renderer/state/ui'
import { useAuthStore } from '@renderer/state/auth'
import { useContactStore } from '@renderer/state/contact'
import { useChatStore } from '@renderer/state/chat'

const uiStore = useUIStore()
const authStore = useAuthStore()
const contactStore = useContactStore()
const chatStore = useChatStore()
const settingsStore = useSettingsStore()
import { historyMessage, observeHistoryReactions } from '@renderer/function/utils/reactionHistory'
import { parseReactionCounts } from '@renderer/function/utils/reactions'
import Emoji from '@renderer/function/model/emoji'
import EmojiFace from './EmojiFace.vue'
import LazyLottie from './LazyLottie.vue'
import { Img } from '@renderer/function/model/img'
import {
    canDisplayRecoveredMedia,
    dbRepairStoredForward,
    getCachedImageSrc,
    getMessageHistoryChat,
    isTauriHistoryAvailable,
    waitForMessageSave,
} from '@renderer/function/utils/localHistoryUtil'
import { fetchForwardContent, resolveHistoryMessageImage } from '@renderer/function/msg'
import {
    canUseHistoryMedia,
    hasForwardContent,
    historyChatForView,
    sameHistoryChat,
    watchMediaRecall,
    type ForwardSegment,
    type HistoryChat,
} from '@renderer/function/utils/messageMedia'
import {
    findImageSegmentByIdentity,
    getImageSegmentIdentity,
    getOptimisticImagePreview,
    getSegmentRenderKey,
    getStableMessageKey,
    resolveDisplayImageSrc,
    type ImageDisplayDecision,
    type ReadyImageTransition,
} from '@renderer/function/utils/imageTransition'
import JsonSegComp from './msg-component/JsonSegComp.vue'
import XmlSegComp from './msg-component/XmlSegComp.vue'
import VoiceMsg from './VoiceMsg.vue'
import InlineVideo from './InlineVideo.vue'
import QuotePreview from './QuotePreview.vue'
import { addMusic, MusicInfo } from './MusicPlayer.vue'

type Msg = any
type IUser = any

defineOptions({ name: 'MsgBody' })

const $t = i18n.global.t

const {
    data,
    selected,
    canRespond,
    type,
    globalMe,
    imageListHeader,
    idPrefix,
} = defineProps<{
    data: any
    selected?: boolean
    canRespond?: boolean
    type?: 'merge' | 'body'
    globalMe?: string
    imageListHeader?: Img | undefined
    idPrefix?: string
}>()

const reactions = computed(() => {
    const group = data.group_id ?? data.infoList?.group_id
    if (!group || type === 'merge' || type === 'body' || settingsStore.sysConfig.close_respond) return []
    return chatStore.getReactions(authStore.loginInfo.uin, group, data.message_id)
})

provide('message-content', data)

const { viewer: viewerRef } = inject<{ viewer: any }>('viewer', { viewer: null })

const emit = defineEmits<{
    scrollToMsg: [...args: any[]]
    imageLoaded: [...args: any[]]
    sendPoke: [...args: any[]]
    respond: [id: number]
    leftMove: [msg: Msg]
    rightMove: [msg: Msg]
    showMenu: [event: MenuEventData, msg: Msg]
}>()

const msgMain = useTemplateRef<HTMLDivElement>('msgMain')

watch(() => [msgMain.value, data, settingsStore.sysConfig.close_respond, authStore.jsonMap?.name] as const,
    ([element, message, disabled, backend], _, onCleanup) => {
        if (!element || type || disabled || backend !== 'NapCat.Onebot' ||
            !(message[historyMessage] || message._from_local_db) || message.message_id == null) return
        const self = authStore.loginInfo.uin
        const group = message.group_id ?? message.infoList?.group_id
        const current = () => !!self && self === authStore.loginInfo.uin &&
            chatStore.chatInfo.show.type === 'group' && String(group) === String(chatStore.chatInfo.show.id) &&
            !message.revoked && !message.revoke && message[historyMessage] !== false &&
            !chatStore.hasReactions(self, group, message.message_id) && chatStore.messageList.includes(message)
        const stop = observeHistoryReactions(element, message, current,
            async () => {
                const response = await Connector.callRawApi('get_msg', { message_id: message.message_id }, 5000)
                if (response?.status === 'ok') return response.data
            },
            likes => [...parseReactionCounts(likes).values()],
            rows => {
                message[historyMessage] = false
                chatStore.restoreReactions(self, group, message.message_id, rows)
            },
        )
        if (stop) onCleanup(stop)
    }, { flush: 'post' })


const moveOptions: VMoveOptions<HTMLDivElement> = {
    moveHook: (_, move: number) => {
        const target = msgMain.value!
        target.style.transform = 'translateX(' + move + 'px)'
    },
    endHook: (_) => {
        const target = msgMain.value!

        target.style.transform = ''
        target.style.transition = 'all 0.3'
    },
    leftLimit: {
        value: uiStore.inch * 0.75,
        type: 'px'
    },
    rightLimit: {
        value: uiStore.inch * 0.75,
        type: 'px'
    },
    moveCondition: {
        minMove: {
            value: uiStore.inch * 0.5,
            type: 'px'
        }
    }
}

//#endregion

//#region == 响应式状态 ================================================================

const View = ViewFuns
const md = markdownit({ breaks: true })
const isMe = ref(false)
const isDev = import.meta.env.DEV
const msgBodyClass = ref('message-body')
const isDebugMsg = Option.get('debug_msg')
const linkViewStyle = ref('')
const pageViewInfo = ref(undefined as { [key: string]: any } | undefined)
const gotLink = ref(false)
const senderInfo = ref(null as any)
const trueLang = getTrueLang()
const textIndex = ref({} as { [key: string]: number })
const resolvedImages = ref({} as Record<string, string>)
const failedImageSources = ref<Record<string, string>>({})
const loadedImageSources = ref<Record<string, string>>({})
const readyImageTransitions = ref<Record<string, ReadyImageTransition>>({})
const imageLayoutStates = ref<Record<string, { long: boolean; light: boolean; width?: string }>>({})
const inFlightPreloads: Record<string, string> = {}
const failedPreloadTargets = ref<Record<string, string>>({})
const preloadTokens: Record<string, number> = {}
const pendingForwards = new Set<ForwardSegment>()
let disposed = false
onBeforeUnmount(() => { disposed = true })
const stableMessageKey = computed(() => getStableMessageKey(data))
const manualImageLoads = ref({} as Record<string, boolean>)
const pendingImageLoads = ref({} as Record<string, boolean>)
const manualVideoLoads = ref({} as Record<string, boolean>)
const pendingFileVideoLoads = ref({} as Record<string, boolean>)
const localFileView = ref<Record<string, any> | undefined>(undefined)
const fileView = computed(() => {
    if (data.fileView && (data.fileView.url || Object.keys(data.fileView).length > 0)) {
        return data.fileView
    }
    return localFileView.value
})

watch(() => fileView.value?.url, (url) => {
    if (url) pendingFileVideoLoads.value = {}
})
const revokedTip = computed(() => {
    if (!data.revoked) return ''
    const opId = data.recall_info?.operator_id
    if (
        chatStore.chatInfo.show.type === 'group' &&
        opId != null &&
        String(opId) !== String(data.sender?.user_id)
    ) {
        const member = chatStore.chatInfo.info.group_members?.find(
            (item: IUser) => String(item.user_id) === String(opId),
        )
        const opName = member ? (member.card || member.nickname || opId) : opId
        return `${opName} ${$t('撤回了一条消息')}`
    }
    return $t('消息已撤回')
})

//#endregion

//#region == 工具函数 ================================================================

function getAtMember(id: number): IUser | number {
    const re = getUserById(id) ?? id
    return re
}
function getUserById(id: number): IUser | undefined {
    if (chatStore.chatInfo.show.type === 'group') {
        if (!chatStore.chatInfo.info.group_members) return id
        const user = chatStore.chatInfo.info.group_members.find((item: IUser) => item.user_id == id)
        if (user) return user
        else return id
    }else {
        const user = contactStore.userList.find((item: IUser) => item.user_id === id)
        if (user) return user
        else return id
    }
}

//#endregion

//#region == 方法函数 ================================================================

async function loadCachedImages() {
    const message = data
    for (const [index, seg] of message.message.entries()) {
        if (disposed || !canUseHistoryMedia(message) || data !== message) return
        if (seg?.type === 'image' && seg.url) await loadCachedImage(seg.url, index)
    }
}

async function loadCachedImage(url: string, index: number) {
    const selfId = authStore.loginInfo?.uin
    if (!selfId || !url || !canUseHistoryMedia(data)) return undefined
    const message = data
    const key = getImageKey(index, url)
    if (resolvedImages.value[key]) return resolvedImages.value[key]
    const src = await getCachedImageSrc(selfId, url)
    if (src && !disposed && canUseHistoryMedia(message) && message === data && selfId === authStore.loginInfo.uin) {
        resolvedImages.value[key] = src
    }
    return src
}

function getImgSrc(url: string | undefined, index: number): string {
    return resolvedImages.value[getImageKey(index, url)] ?? backend.proxyUrl(url ?? '')
}

function getImageIdentity(index: number): string {
    return getImageSegmentIdentity(data.message, index) ?? `seg-${index}`
}

function getDisplayImageDecision(item: { url?: string }, index: number): ImageDisplayDecision {
    const imageId = getImageIdentity(index)
    const targetSrc = getImgSrc(item.url, index)
    const optimisticRaw = getOptimisticImagePreview(item, toRaw)
    const optimisticPreviewSrc = optimisticRaw ? backend.proxyUrl(optimisticRaw) : undefined
    return resolveDisplayImageSrc({
        targetSrc,
        readyTransition: readyImageTransitions.value[imageId],
        loadedSrc: loadedImageSources.value[imageId],
        optimisticPreviewSrc,
        failedSrc: failedImageSources.value[imageId],
        preloadFailed: failedPreloadTargets.value[imageId] === targetSrc,
    })
}

function getDisplayImgSrc(item: { url?: string }, index: number): string {
    return getDisplayImageDecision(item, index).src
}

function preloadImageUrl(src: string): Promise<boolean> {
    if (!src) return Promise.resolve(false)
    return new Promise((resolve) => {
        const img = new Image()
        let settled = false
        const finish = (ok: boolean) => {
            if (settled) return
            settled = true
            img.onload = null
            img.onerror = null
            resolve(ok)
        }
        const decodeAndFinish = () => {
            if (typeof img.decode === 'function') {
                img.decode().then(() => finish(true), () => finish(true))
            } else {
                finish(true)
            }
        }
        img.onload = decodeAndFinish
        img.onerror = () => finish(false)
        img.src = src
        if (img.complete && img.naturalWidth > 0) {
            decodeAndFinish()
        }
    })
}

async function preloadTargetImage(imageId: string, targetSrc: string) {
    if (!targetSrc || disposed) return
    if (inFlightPreloads[imageId] === targetSrc || failedPreloadTargets.value[imageId] === targetSrc) return
    const message = data
    const token = (preloadTokens[imageId] ?? 0) + 1
    preloadTokens[imageId] = token
    inFlightPreloads[imageId] = targetSrc
    try {
        let preloadSrc = targetSrc
        if (backend.isMobile() && !preloadSrc.startsWith('data:')) {
            preloadSrc = await backend.proxyImageUrl(preloadSrc)
        }
        if (disposed || preloadTokens[imageId] !== token || message !== data) return
        const ok = await preloadImageUrl(preloadSrc)
        if (disposed || preloadTokens[imageId] !== token || message !== data) return
        const current = findImageSegmentByIdentity(data.message, imageId)
        if (!current || getImgSrc(current.segment.url, current.index) !== targetSrc) return
        if (ok) {
            readyImageTransitions.value[imageId] = { target: targetSrc, src: preloadSrc }
            loadedImageSources.value[imageId] = preloadSrc
            delete failedPreloadTargets.value[imageId]
            if (failedImageSources.value[imageId] === preloadSrc || failedImageSources.value[imageId] === targetSrc) {
                delete failedImageSources.value[imageId]
            }
        } else {
            failedPreloadTargets.value[imageId] = targetSrc
        }
    } finally {
        if (inFlightPreloads[imageId] === targetSrc) {
            delete inFlightPreloads[imageId]
        }
    }
}

watch(
    () => {
        if (!Array.isArray(data.message)) return []
        return data.message.map((item: any, index: number) => {
            if (item?.type !== 'image' || item.file === 'marketface') return null
            const imageId = getImageIdentity(index)
            const targetSrc = getImgSrc(item.url, index)
            const hidden = shouldShowImagePlaceholder(item, index)
            const decision = getDisplayImageDecision(item, index)
            return {
                imageId,
                targetSrc,
                shouldPreload: !hidden && decision.shouldPreloadTarget,
            }
        })
    },
    (entries) => {
        const validImageIds = new Set<string>()
        for (const entry of entries) {
            if (!entry) continue
            validImageIds.add(entry.imageId)
            if (entry.shouldPreload && entry.targetSrc) {
                void preloadTargetImage(entry.imageId, entry.targetSrc)
            }
        }
        const staleSlots = new Set<string>([
            ...Object.keys(loadedImageSources.value),
            ...Object.keys(readyImageTransitions.value),
            ...Object.keys(imageLayoutStates.value),
            ...Object.keys(failedImageSources.value),
            ...Object.keys(failedPreloadTargets.value),
        ])
        for (const slot of staleSlots) {
            if (!validImageIds.has(slot)) {
                delete loadedImageSources.value[slot]
                delete readyImageTransitions.value[slot]
                delete imageLayoutStates.value[slot]
                delete failedImageSources.value[slot]
                delete failedPreloadTargets.value[slot]
                delete inFlightPreloads[slot]
            }
        }
    },
    { immediate: true },
)

function getImageSlotKey(index: number) {
    const chat = chatStore.chatInfo.show
    return `${authStore.loginInfo.uin}-${chat.type}-${chat.id}-${stableMessageKey.value}-${getImageIdentity(index)}`
}

function getImageKey(index: number, url: string | undefined) {
    return `${getImageSlotKey(index)}-${url ?? ''}`
}

function imageLoading(key: string) {
    return pendingImageLoads.value[key] === true
}

function shouldShowImagePlaceholder(item: { type: string, url: string }, index: number) {
    if (item.type !== 'image') return false
    if (settingsStore.sysConfig.opt_no_auto_load_image !== true) return false

    return manualImageLoads.value[getImageSlotKey(index)] !== true
}

function getVideoKey(index: number, item: any) {
    return getVideoLoadKey(data, index, item?.url ?? item?.file_id ?? getFileItemName(item))
}

function shouldShowVideoPlaceholder(item: any, index: number) {
    if (item?.type !== 'video') return false
    return shouldDeferVideoLoad(
        settingsStore.sysConfig.opt_no_auto_load_video,
        manualVideoLoads.value[getVideoKey(index, item)],
    )
}

function loadVideo(item: any, index: number) {
    manualVideoLoads.value[getVideoKey(index, item)] = true
}

function isFileViewVideo(view: any) {
    return Boolean(view?.url) && isVideoFileExt(view?.ext)
}

function isFileVideoPending(item: any, index: number) {
    return pendingFileVideoLoads.value[getVideoKey(index, item)] === true && !fileView.value?.url
}

function shouldShowFileVideoPlaceholder(item: any, index: number) {
    if (!isVideoFileItem(item) && !isFileViewVideo(fileView.value)) return false
    if (
        shouldDeferVideoLoad(
            settingsStore.sysConfig.opt_no_auto_load_video,
            manualVideoLoads.value[getVideoKey(index, item)],
        )
    ) {
        return true
    }
    return isFileVideoPending(item, index)
}

function shouldShowFileView(item: any, index: number) {
    const view = fileView.value
    const hasFileView = Boolean(view) && Object.keys(view).length > 0
    return hasFileView || shouldShowFileVideoPlaceholder(item, index)
}

function getAtClass(who: number | string) {
    let back = 'msg-at'
    if (isMe.value && type != 'merge') {
        back += ' me'
    }
    if (authStore.loginInfo.uin == who || who == 'all') {
        back += ' atme'
    }
    return back
}

function getAtName(item: { [key: string]: any }) {
    if (item.qq == 'all') {
        return '@' + $t('全体成员')
    }
    if (item.text != undefined) {
        return item.text
    } else {
        for (let i = 0; i < chatStore.chatInfo.info.group_members.length; i++) {
            const user = chatStore.chatInfo.info.group_members[i]
            if (user.user_id == Number(item.qq)) {
                return ('@' + (user.card != '' && user.card != null? user.card: user.nickname))
            }
        }
        return '@' + item.qq
    }
}

function imgStyle(length: number, at: number, isFace: boolean) {
    let style = 'msg-img'
    if (type == 'body') {
        return style
    }
    if (isFace) {
        style += ' face'
    }
    if (length === 1) {
        return (style += ' alone')
    }
    if (at === 0) {
        return (style += ' top')
    }
    if (at === length - 1) {
        return (style += ' button')
    }
    return style
}

function imgClick(item: { url?: string }) {
    if (viewerRef?.value && imageListHeader) {
        viewerRef.value.openBySrc(imageListHeader, item.url ?? '', item)
    }
}

function messageImageFailed(item: { url?: string }, index: number, event: Event) {
    const imageId = getImageIdentity(index)
    const decision = getDisplayImageDecision(item, index)
    const src = decision.src
    const elementSrc = (event.currentTarget as HTMLImageElement).getAttribute('src')
    if (elementSrc !== src) return
    if (loadedImageSources.value[imageId] === src) {
        delete loadedImageSources.value[imageId]
    }
    failedImageSources.value[imageId] = src
    if (!decision.isFallback) {
        void retryHistoryImage(item, index)
    }
}

async function retryHistoryImage(item: { url?: string }, index: number) {
    const selfId = authStore.loginInfo.uin
    const key = getImageKey(index, item.url)
    if (!isTauriHistoryAvailable() || !selfId || pendingImageLoads.value[key]) return
    const message = data
    const imageId = getImageIdentity(index)
    pendingImageLoads.value[key] = true
    try {
        const chat = type === 'merge' ? undefined : historyChatForView(chatStore.chatInfo.show)
        const src = await resolveHistoryMessageImage(selfId, message, index, chat)
        if (src && !disposed && canUseHistoryMedia(message) && message === data && selfId === authStore.loginInfo.uin) {
            resolvedImages.value[getImageKey(index, item.url)] = src
            delete failedImageSources.value[imageId]
            delete failedPreloadTargets.value[imageId]
        }
    } finally {
        pendingImageLoads.value[key] = false
    }
}

async function loadImage(item: { url: string }, index: number) {
    const message = data
    const slot = getImageSlotKey(index)
    const key = getImageKey(index, item.url)
    if (manualImageLoads.value[slot] || pendingImageLoads.value[key]) return

    pendingImageLoads.value[key] = true
    try {
        if (message._from_local_db) await loadCachedImage(item.url, index)
        if (disposed || !canUseHistoryMedia(message) || message !== data || slot !== getImageSlotKey(index)) return
        manualImageLoads.value[slot] = true
    } finally {
        pendingImageLoads.value[key] = false
    }
    if (!item.url) void retryHistoryImage(item, index)
}

function preImgClick(img: string) {
    if (viewerRef?.value) {
        viewerRef.value.open(new Img(img))
    }
}

async function imageLoaded(event: Event, imageId?: string) {
    const img = event.target as HTMLImageElement

    if(backend.isMobile() && img.src && !img.src.startsWith('data:')
        && img.dataset.type === 'image') {
        img.src = await backend.proxyImageUrl(img.src)
        return
    }

    const loadedSrc = img.getAttribute('src') || img.currentSrc || img.src
    if (imageId !== undefined && loadedSrc) {
        loadedImageSources.value[imageId] = loadedSrc
        if (failedImageSources.value[imageId] === loadedSrc) {
            delete failedImageSources.value[imageId]
        }
    }

    const vh = document.documentElement.clientHeight || document.body.clientHeight
    const imgHeight = img.naturalHeight || img.height
    let imgWidth = img.naturalWidth || img.width

    const aspectRatio = imgWidth > 0 ? imgHeight / imgWidth : 0
    const isLong = aspectRatio > 2.5

    if (!isLong && imgHeight > vh * 0.35 && imgHeight > 0) {
        imgWidth = (imgWidth * (vh * 0.35)) / imgHeight
    }

    const widthCss = `${imgWidth}px`
    if (imageId !== undefined) {
        imageLayoutStates.value[imageId] = {
            long: isLong,
            light: isLong ? Boolean(imageLayoutStates.value[imageId]?.light) : false,
            width: widthCss,
        }
    } else {
        img.classList.toggle('long-img', isLong)
        if (!isLong) img.classList.remove('light')
        img.style.setProperty('--width', widthCss)
    }

    if (isLong) {
        try {
            const picLight = ( await getForegroundToneGridFromImageUrl(backend.proxyUrl(img.src), 0.4))[1][1] === 'light'
            if (!disposed) {
                if (imageId !== undefined) {
                    const current = imageLayoutStates.value[imageId]
                    if (current?.long) {
                        imageLayoutStates.value[imageId] = { ...current, light: picLight }
                    }
                } else {
                    img.classList.toggle('light', picLight)
                }
            }
        } catch {
            // do nothing
        }
    }

    emit('imageLoaded', img.offsetHeight)
}

function imgLoadFail(event: Event) {
    const sender = event.currentTarget as HTMLImageElement
    const parent = sender.parentNode as HTMLDivElement
    parent.style.display = 'flex'
    parent.style.flexDirection = 'column'
    parent.style.alignItems = 'center'
    parent.style.padding = '20px 50px'
    parent.style.border = '2px dashed var(--color-card-2)'
    parent.style.borderRadius = '10px'
    parent.style.margin = '10px 0'
    parent.innerText = ''
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 512 512')
    svg.innerHTML =
        '<path d="M119.4 44.1c23.3-3.9 46.8-1.9 68.6 5.3l49.8 77.5-75.4 75.4c-1.5 1.5-2.4 3.6-2.3 5.8s1 4.2 2.6 5.7l112 104c2.9 2.7 7.4 2.9 10.5 .3s3.8-7 1.7-10.4l-60.4-98.1 90.7-75.6c2.6-2.1 3.5-5.7 2.4-8.8L296.8 61.8c28.5-16.7 62.4-23.2 95.7-17.6C461.5 55.6 512 115.2 512 185.1v5.8c0 41.5-17.2 81.2-47.6 109.5L283.7 469.1c-7.5 7-17.4 10.9-27.7 10.9s-20.2-3.9-27.7-10.9L47.6 300.4C17.2 272.1 0 232.4 0 190.9v-5.8c0-69.9 50.5-129.5 119.4-141z"/>'
    svg.style.width = '40px'
    svg.style.opacity = '0.8'
    svg.style.fill = 'var(--color-main)'
    if (isMe.value) {
        svg.style.fill = 'var(--color-font-r)'
    }
    parent.appendChild(svg)
    const span = document.createElement('span')
    span.innerText = $t('加载图片失败')
    span.style.marginTop = '10px'
    span.style.fontSize = '0.8rem'
    span.style.color = 'var(--color-font-2)'
    if (isMe.value) {
        span.style.color = 'var(--color-font-1-r)'
    }
    parent.appendChild(span)
    const a = document.createElement('a')
    a.innerText = $t('预览图片')
    a.target = '__blank'
    a.href = sender.src
    a.style.marginTop = '10px'
    a.style.fontSize = '0.7rem'
    a.style.color = 'var(--color-font-2)'
    if (isMe.value) {
        a.style.color = 'var(--color-font-1-r)'
    }
    parent.appendChild(a)
}

async function parseText(index: number) {

    let text = data.message[index].text

    const logger = new Logger()
    text = ViewFuns.parseText(text)
    const filtedText = text.replace(/(.)(\1{10,})/g, '$1<span style="opacity:0.7;margin-right:10px;">...</span>')
    if(filtedText != text) {
        const style = 'display:block;margin-top:10px;opacity:0.7;cursor:pointer;'
        text = filtedText + '<a style="' + style +'" data-raw="' + text + '" onclick="this.parentNode.innerText = this.dataset.raw;return false;">' + $t('显示原始消息') + '</a>'
    }

    if(type == 'body') {
        textIndex.value[index] = text
        return
    }

    const reg = /(http|https):\/\/[\w\-_]+(\.[\w\-_]+)+([\w\-.,@?^=%&:/~+#]*[\w\-@?^=%&/~+#])?/gi
    text = text.replaceAll(reg, '<a href="" data-link="$&" onclick="return false">$&</a>')
    const linkList = text.match(reg)
    if (linkList !== null && !gotLink.value && !isDebugMsg && !settingsStore.sysConfig.close_link_preview) {
        queueMicrotask(async() => {
            if (settingsStore.sysConfig.close_link_preview === true) return
            gotLink.value = true
            const fistLink = linkList[0]
            let protocol = ''
            let domain = ''
            try {
                protocol = new URL(fistLink).protocol + '//'
                domain = new URL(fistLink).hostname
            } catch (ignore) {
                // ignore
            }
            sendStatEvent('link_view', { domain: domain })

            try {
                let linkData = null as any
                let finaLink = fistLink
                try {
                    finaLink = await backend.call('Onebot', 'sys:getFinalRedirectUrl', true, fistLink)
                    if(!finaLink) {
                        finaLink = fistLink
                    }
                } catch(_) { /**/ }
                const showLinkList = {
                    music163: ['music.163.com', '163cn.tv'],
                }
                for (const key of Object.keys(showLinkList) as Array<keyof typeof showLinkList>) {
                    if (showLinkList[key].some((item: string) => finaLink.includes(item))) {
                        linkData = await linkView[key](finaLink)
                    }
                }
                if(!linkData) {
                    if (!backend.isWeb()) {
                        let html = await backend.call('Onebot', 'sys:getHtml', true, finaLink)
                        if(html) {
                            const headEnd = html.indexOf('</head>')
                            html = html.slice(0, headEnd)
                            const ogRegex = /<meta\s+property="og:([^"]+)"\s+content="([^"]+)"\s*\/?>/g
                            const ogTags = {} as {[key: string]: string}
                            let match: string[] | null
                            while ((match = ogRegex.exec(html)) !== null) {
                                ogTags[`og:${match[1]}`] = match[2]
                            }
                            linkData = ogTags
                        }
                    } else {
                        const response = await fetch(`${import.meta.env.VITE_APP_LINK_VIEW}/${encodeURIComponent(fistLink)}`)
                        if(response.ok) {
                            const res = await response.json()
                            if (res.status === undefined && Object.keys(res).length > 0) {
                                linkData = res
                            }
                        }
                    }
                }

                logger.add(LogType.DEBUG, 'Link View: ', linkData)
                if(linkData) {
                    loadLinkPreview(protocol + domain, linkData)
                }
            } catch (err) {
                logger.add(LogType.DEBUG, 'Link View failed: ', err)
            }
        })
    }
    textIndex.value[index] = text
}

function loadLinkPreview(domain: string, res: any) {
    const logger = new Logger()
    logger.debug('获取链接预览成功: ' + res['og:title'])
    if(res != undefined) {
        if (res.type == undefined) {
            if(Object.keys(res).length > 0) {
                let imgUrl = res['og:image']
                if (imgUrl && !imgUrl.startsWith('http') && !imgUrl.startsWith('www')) {
                    imgUrl = new URL(imgUrl.startsWith('/') ? imgUrl : '/' + imgUrl, domain).toString()
                }
                const pageData = {
                    site: res['og:site_name'] === undefined ? '' : res['og:site_name'],
                    title: res['og:title'] === undefined ? '' : res['og:title'],
                    desc: res['og:description'] === undefined ? '' : res['og:description'],
                    img: imgUrl,
                    link: res['og:url'],
                }
                pageViewInfo.value = pageData
            }
        } else {
            pageViewInfo.value = res
        }
    }
}

function linkViewPicFin() {
    const img = document.getElementById(
        data.message_id + '-linkview-img',
    ) as HTMLImageElement
    if (img !== null) {
        const w = img.naturalWidth
        const h = img.naturalHeight
        if (w > h) {
            linkViewStyle.value = 'large'
        }
    }
}
function linkViewPicErr() {
    if(pageViewInfo.value)
        pageViewInfo.value.img = undefined
}

function hiddenUserInfo() {
    if (chatStore.chatInfo.info.now_member_info !== undefined) {
        chatStore.chatInfo.info.now_member_info = undefined
    }
}

function downloadFile(fileData: any, message_id: string) {
    let name = authStore.jsonMap.file_download?.private_name
    if(chatStore.chatInfo.show.type == 'group') {
        name = authStore.jsonMap.file_download?.name
    }
    Connector.send(name, {
        file_id: fileData.file_id,
        group_id: chatStore.chatInfo.show.type == 'group' ? chatStore.chatInfo.show.id : undefined,
    },
        'downloadFile_' + message_id + '_' + btoa(encodeURIComponent(fileData.name ?? fileData.file_name)),
    )
}

function textClick(event: Event) {
    const target = event.target as HTMLElement
    if (target.dataset.link) {
        const link = target.dataset.link
        openLink(link)
    }
}

function findMutableMessage(): Record<string, any> | undefined {
    const rawData = toRaw(data)
    const byRef = (item: any) => toRaw(item) === rawData
    const byId = (item: any) =>
        data.message_id != null &&
        item?.message_id != null &&
        String(item.message_id) === String(data.message_id)

    const fromList = chatStore.messageList.find(byRef)
    if (fromList) return fromList
    for (const layer of chatStore.mergeMsgStack) {
        const fromMerge = layer.messageList?.find(byRef)
        if (fromMerge) return fromMerge
    }

    const fromListById = chatStore.messageList.find(byId)
    if (fromListById) return fromListById
    for (const layer of chatStore.mergeMsgStack) {
        const fromMergeById = layer.messageList?.find(byId)
        if (fromMergeById) return fromMergeById
    }
    return undefined
}

function setMessageFileView(nextView: Record<string, any>) {
    const target = findMutableMessage()
    if (target) {
        target.fileView = nextView
    } else {
        localFileView.value = nextView
    }
}

function requestFilePreviewUrl(fileData: any, ext: string, force = false): boolean {
    if (!force && (data.fileView != undefined || localFileView.value != undefined)) {
        return false
    }
    if (fileData?.url) {
        setMessageFileView({ url: fileData.url, ext })
        return true
    }

    let dlName = authStore.jsonMap.file_download?.private_name
    if (chatStore.chatInfo.show.type == 'group') {
        dlName = authStore.jsonMap.file_download?.name
    }
    const msgKey = data.message_id ?? fileData?.file_id
    if (dlName && fileData?.file_id && msgKey != null) {
        const target = findMutableMessage()
        if (target) {
            target.fileView = target.fileView ?? {}
        }
        Connector.send(
            dlName,
            {
                file_id: fileData.file_id,
                group_id: chatStore.chatInfo.show.type == 'group' ? chatStore.chatInfo.show.id : undefined,
            },
            'loadFileBase_' + msgKey + '_' + ext,
        )
        return true
    }
    return false
}

function loadFileBase(
    fileData: any,
    name: string,
    _messageId: StringifyOptions,
    index = 0,
) {
    const ext = getFileExtension(name)
    if (ext && data.fileView == undefined && !isFileVideoPending(fileData, index)) {
        const list = [
            'jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp',
            'mp4', 'avi', 'mkv', 'flv',
            'txt', 'md',
        ]
        if (
            list.includes(ext) &&
            shouldAutoFetchFilePreview(
                ext,
                settingsStore.sysConfig.opt_no_auto_load_video,
                manualVideoLoads.value[getVideoKey(index, fileData)],
            )
        ) {
            requestFilePreviewUrl(fileData, ext)
        }
    }
    return name
}

function loadFileVideo(item: any, index: number) {
    const key = getVideoKey(index, item)
    if (pendingFileVideoLoads.value[key]) return

    manualVideoLoads.value[key] = true
    if (fileView.value?.url) return

    const ext = getFileExtension(getFileItemName(item)) || 'mp4'
    const requested = requestFilePreviewUrl(item, ext, true)
    if (!requested) {
        manualVideoLoads.value[key] = false
        new PopInfo().add(PopType.ERR, $t('加载失败'))
        return
    }
    if (!fileView.value?.url) {
        pendingFileVideoLoads.value[key] = true
    }
}

function getTxtUrl(view: any) {
    const url = view.url
    fetch(url)
        .then((r) => r.blob())
        .then((blob) => {
            const reader = new FileReader()
            reader.readAsText(blob, 'utf-8')
            reader.onload = function () {
                const txt = reader.result as string
                view.txt = txt.length > 300? txt.slice(0, 300) + '…': txt
            }
        })
}

function hasCard() {
    let hasCard = false
    data.message.forEach((item: any) => {
        if (item.type === 'json' || item.type === 'xml') {
            hasCard = true
        }
    })
    return hasCard
}

function hasMarkdown() {
    let hasMarkdown = false
    data.message.forEach((item: any) => {
        if (item.type === 'markdown') {
            hasMarkdown = true
        }
    })
    return hasMarkdown
}

function sendPoke() {
    emit('sendPoke', data.sender.user_id)
}

async function showPock() {
    if (data.message_id ==
        chatStore.messageList[chatStore.messageList.length - 1].message_id &&
        (new Date().getTime() - getViewTime(data.time)) / 1000 < 5) {
        let windowInfo = null as {
            x: number
            y: number
            width: number
            height: number
        } | null
        if (backend.isDesktop()) {
            windowInfo = await backend.call('Onebot', 'win:getWindowInfo', true)
        }
        const message = document.getElementById('chat-' + data.message_id)
        let item = document.getElementById('app')
        if (backend.isDesktop()) {
            item = message?.getElementsByClassName('poke-hand')[0] as HTMLImageElement
        }
        nextTick(() => {
            pokeAnime(item, windowInfo)
        })
    }
}

function isSuperFaceMsg() {
    if (settingsStore.sysConfig.use_super_face === false) return false
    if (data.message.length !== 1) return false
    const seg = data.message.at(0)
    if (seg.type !== 'face') return
    return Emoji.allSuperList.has(Number(seg.id))
}

function getMdHTML(str: string, id: string) {
    const html = md.render(str)
    const div = document.createElement('div')
    div.innerHTML = html
    const imgs = div.getElementsByTagName('img')
    for(let i=0; i<imgs.length; i++) {
        const img = imgs[i]
        const alt = img.getAttribute('alt')
        if(alt) {
            const size = alt.split('#')
            if(size.length == 3) {
                img.style.width = size[1]
                img.style.height = size[2]
            }
        }
    }
    const links = div.getElementsByTagName('a')
    for(let i=0; i<links.length; i++) {
        const link = links[i]
        const href = link.getAttribute('href')
        if(href) {
            link.setAttribute('data-link', href)
            link.setAttribute('href', '')
            link.onclick = (e) => {
                e.preventDefault()
                openLink(href)
            }
        }
    }

    setTimeout(() => {
        const body = document.getElementById(id)
        if(body) {
            body.innerHTML = ''
            body.appendChild(div)
        }
    }, 500)

    return id
}

function sendPlay(info: MusicInfo) {
    addMusic(info, 'current', true)
}

async function openMerge(seg: ForwardSegment) {
    if (!canUseHistoryMedia(data)) return
    if (!hasForwardContent(seg)) {
        await openRecoveredForward(seg)
        return
    }
    showForwardContent(data, seg.content)
}

async function openRecoveredForward(seg: ForwardSegment) {
    if (pendingForwards.has(seg)) return
    const message = data
    const selfId = authStore.loginInfo.uin
    const viewedChat = chatStore.chatInfo.show
    const viewId = viewedChat.id
    const viewType = viewedChat.type
    const isCurrent = () => !disposed && message === data && canUseHistoryMedia(message) &&
        selfId === authStore.loginInfo.uin && viewId === chatStore.chatInfo.show.id &&
        viewType === chatStore.chatInfo.show.type && message.message?.includes(seg)
    const saveHistory = type !== 'merge' && selfId && isTauriHistoryAvailable()
    const chat = saveHistory ? historyChatForView(viewedChat) : undefined
    const stopWatching = watchMediaRecall(selfId, chat, message)
    pendingForwards.add(seg)
    try {
        const content = await fetchForwardContent(seg.id)
        if (!isCurrent()) return
        if (content && chat && message.message_id != null) {
            const canShow = await storeRecoveredForward(selfId, chat, message, seg, content, isCurrent)
            if (!isCurrent() || !canShow) return
        }
        if (content) seg.content = content
    } catch (error) {
        if (isCurrent()) new Logger().error(error as Error, '合并转发解析失败')
    } finally {
        stopWatching?.()
        pendingForwards.delete(seg)
    }

    if (!isCurrent()) return
    if (hasForwardContent(seg)) {
        showForwardContent(message, seg.content)
        return
    }
    new PopInfo().add(PopType.ERR, $t('合并转发解析失败'))
}

async function storeRecoveredForward(
    selfId: number | string,
    chat: HistoryChat,
    message: any,
    seg: ForwardSegment,
    content: any[],
    isCurrent: () => boolean,
) {
    if (!sameHistoryChat(chat, getMessageHistoryChat(selfId, message, chat))) return false
    const messageId = String(message.message_id)
    await waitForMessageSave(selfId, messageId)
    if (!isCurrent()) return false
    const segments = message.message.map((item: any) => item === seg ? { ...seg, content } : null)
    const updated = await dbRepairStoredForward(selfId, chat, messageId, segments)
    return canDisplayRecoveredMedia(updated, !!message._from_local_db)
}

function showForwardContent(message: any, content: any[]) {
    const mergeData: MergeStackData = {
        messageList: content,
        imageList: [],
        placeCache: 0,
        forwardMsg: message
    }
    const imgList = [] as {
        index: number
        message_id: string
        img_url: string
    }[]
    let index = 0
    mergeData.messageList.forEach((item) => {
        item.message.forEach((msg) => {
            if (msg.type == 'image') {
                imgList.push({
                    index: index,
                    message_id: item.message_id,
                    img_url: msg.url,
                })
                index++
            }
        })
    })
    mergeData.imageList = imgList

    chatStore.mergeMsgStack.push(mergeData)
}

//#endregion

//#region == 生命周期 ================================================================

onMounted(() => {
    isMe.value =
        Number(authStore.loginInfo.uin) ===
        Number(data.sender.user_id)
    if(globalMe) {
        isMe.value = globalMe == 'Y'
    }
    watch(
        () => chatStore.chatInfo.info.group_members.length,
        () => {
            senderInfo.value =
                chatStore.chatInfo.info.group_members.filter(
                    (item: any) => {
                        return item.user_id == data.sender.user_id
                    },
                )[0]
        },
    )
    senderInfo.value = chatStore.chatInfo.info.group_members.filter(
        (item: any) => {
            return item.user_id == data.sender.user_id
        },
    )[0]
    for (let i = 0; i < data.message.length; i++) {
        const item = data.message[i]
        if(item.type == 'text') {
            parseText(i)
        }
    }
    if (data._from_local_db && settingsStore.sysConfig.opt_no_auto_load_image !== true) {
        loadCachedImages()
    }
    if(isSuperFaceMsg()) {
        msgBodyClass.value += ' super-face'
    }
    if(type != 'body') {
        if(isMe.value && type != 'merge') {
            msgBodyClass.value += ' me'
        }
        if(settingsStore.sysConfig.opt_ind_message === true) {
            msgBodyClass.value += ' right'
        }
    }
})

//#endregion
</script>
<style>
    .dev-local-tag {
        display: inline-block;
        padding: 1px 7px !important;
        background: var(--color-card) !important;
        color: var(--color-font-2) !important;
    }
    .emoji-like {
        flex-direction: row;
        display: flex;
        width: 100%;
    }
    .emoji-like-body {
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        max-width: calc(100% - 50px);
        margin-left: 50px;
        margin-top: 10px;
    }
    .emoji-like-body > button {
        border: none;
        font: inherit;
        color: inherit;
        display: inline-flex;
        align-items: center;
        white-space: nowrap;
        background: var(--color-card-1);
        border-radius: 7px;
        margin-right: 5px;
        padding: 5px 15px;
        margin-bottom: 5px;
    }
    .emoji-like-body img {
        width: 15px;
        height: 15px;
    }
    .emoji-like-body span {
        color: var(--color-font-2);
        margin-left: 10px;
        font-size: 0.8rem;
    }
    .emoji-like-body span.emoji-face {
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    .emoji-like-body .emoji-face {
        width: 20px;
        height: 20px;
        font-size: 1rem;
        margin: 0;
    }
    .emoji-like-body button:enabled {
        cursor: pointer;
    }
    .emoji-like-body button.me-send {
        background-color: var(--color-main);
    }
    .emoji-like-body button:enabled:hover {
        background: var(--color-font);
    }
    .emoji-like-body > .me-send :is(span, svg) {
        color: var(--color-font-r);
    }

    @media (min-width: 992px) {
        .emoji-like.me {
            flex-direction: row-reverse;
        }
        .emoji-like.me > div.emoji-like-body {
            flex-direction: row-reverse;
            margin-right: 45px;
            margin-left: 0;
        }
    }

    .link-view-bilibili {
        flex-direction: column;
        cursor: pointer;
        width: 100%;
    }
    .link-view-bilibili > div.user {
        display: flex;
        align-items: center;
        margin-bottom: 10px;
    }
    .link-view-bilibili > div.user > img {
        width: 20px;
        border-radius: 100%;
        border: 2px solid transparent;
        outline: 2px solid var(--color-card);
    }
    .link-view-bilibili > div.user > span {
        flex: 1;
        margin-left: 10px;
        margin-right: 40px;
    }
    .link-view-bilibili > div.user > a {
        color: var(--color-font-2);
        font-size: 0.8rem;
    }
    .link-view-bilibili > img {
        margin-bottom: 10px;
        max-width: 100% !important;
        max-height: 30vh !important;
        width: fit-content;
        object-fit: contain;
    }
    .link-view-bilibili > a {
        color: var(--color-font-2) !important;
        font-size: 0.8rem;
        max-height: 4rem;
        overflow-y: scroll;
    }
    .link-view-bilibili > a::-webkit-scrollbar {
        background: transparent;
    }
    .link-view-bilibili > div.data {
        display: flex;
        flex-direction: row;
        align-items: center;
        font-size: 0.8rem;
        margin-top: 10px;
        justify-content: space-around;
        opacity: 0.7;
    }

    .link-view-music163 {
        width: calc(100% + 60px);
        margin-right: -60px;
        display: flex;
    }
    .link-view-music163 div {
        display: flex;
        flex-direction: column;
        flex: 1;
    }
    .link-view-music163 img {
        width: 60px;
        height: 60px;
        border-radius: 7px;
        margin-left: 20px;
    }
    .link-view-music163 a {
        text-wrap: nowrap;
        font-weight: bold;
        margin: 0;
    }
    .link-view-music163 span {
        text-wrap: nowrap;
        font-size: 0.8rem;
        opacity: 0.7;
    }
    .link-view-music163 svg {
        --size: 20px;
        color: #545454;
        width: var(--size);
        height: var(--size);
        padding: calc(calc(60px - var(--size)) / 2);
        transform: translateX(-100%);
    }
    .link-view-music163 svg.light {
        color: #e5e5e5;
    }
</style>
