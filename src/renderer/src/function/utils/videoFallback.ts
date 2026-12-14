type VideoState = Pick<HTMLVideoElement, 'readyState' | 'videoWidth' | 'videoHeight'>
    & { error: Pick<MediaError, 'code'> | null }

export function needsVideoFallback(video: VideoState): boolean {
    // MEDIA_ERR_ABORTED is expected when a message leaves the viewport.
    if (video.error) return video.error.code !== 1
    // Chromium can play only the audio track without reporting a decode error.
    // Wait for HAVE_CURRENT_DATA so metadata loading cannot trigger this.
    return video.readyState >= 2 && video.videoWidth === 0 && video.videoHeight === 0
}
