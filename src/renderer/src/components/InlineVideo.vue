<template>
    <video v-if="!failed" :src="src"
        playsinline controls muted
        autoplay
        @loadeddata="checkVideo" @playing="checkVideo" @error="checkVideo" />
    <div v-else class="video-fallback">
        <div role="status">
            {{ error || (busy ? $t('正在准备视频…') : $t('当前环境无法播放此视频')) }}
        </div>
        <div class="actions">
            <button type="button" :disabled="busy" @click.stop="handleVideo(false)">
                {{ $t('下载') }}
            </button>
            <button type="button" :disabled="busy" @click.stop="handleVideo(true)">
                {{ backend.isWeb() ? $t('在新标签页打开') : $t('用系统播放器打开') }}
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { i18n } from '@renderer/main'
import { backend } from '@renderer/runtime/backend'
import { downloadFile } from '@renderer/function/utils/appUtil'
import { needsVideoFallback } from '@renderer/function/utils/videoFallback'

const props = defineProps<{ src: string, ext: string }>()
const t = i18n.global.t
const failed = ref(false)
const busy = ref(false)
const error = ref('')

function checkVideo(event: Event) {
    const video = event.currentTarget as HTMLVideoElement
    if (!needsVideoFallback(video)) return
    video.pause()
    failed.value = true
}

async function handleVideo(open: boolean) {
    if (busy.value) return
    busy.value = true
    error.value = ''
    const finish = (): undefined => {
        busy.value = false
    }
    const fail = () => {
        error.value = open ? t('无法打开视频，请尝试下载') : t('下载失败')
        finish()
    }
    try {
        const url = backend.unProxyUrl(props.src)
        if (!['http:', 'https:'].includes(new URL(url).protocol)) return fail()
        if (backend.isMobile() || (open && backend.isDesktop())) {
            const ok = await backend.call('Onebot', open ? 'sys:openVideo' : 'sys:downloadVideo',
                true, { url, ext: props.ext })
            if (!ok) return fail()
            finish()
        } else if (open) {
            window.open(url, '_blank', 'noopener,noreferrer')
            finish()
        } else {
            downloadFile(url, 'video-' + Date.now() + '.' + props.ext,
                () => undefined, finish, finish, fail)
        }
    } catch {
        fail()
    }
}
</script>

<style scoped>
.video-fallback {
    padding: 16px;
    text-align: center;
    font-size: 0.9rem;
}
.actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 10px;
}
.actions button {
    padding: 6px 10px;
    border-radius: 6px;
    border: 1px solid currentColor;
    background: transparent;
    color: inherit;
    cursor: pointer;
}
.actions button:disabled {
    opacity: 0.55;
    cursor: wait;
}
</style>
