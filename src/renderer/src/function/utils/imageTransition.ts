export interface ImageDisplayDecision {
    /** The src to bind to <img :src>. */
    src: string
    /** Whether targetSrc should be preloaded offscreen before switching. */
    shouldPreloadTarget: boolean
    /** Whether the currently displayed src is a temporary fallback preview. */
    isFallback: boolean
}

export interface ReadyImageTransition {
    target: string
    src: string
}

const optimisticImagePreviews = new WeakMap<object, string>()

export function getStableMessageKey(
    msg: { fake_message_id?: string | number; message_id?: string | number } | undefined,
): string {
    return String(msg?.fake_message_id ?? msg?.message_id ?? '')
}

export function isUsableImagePreviewUrl(url: unknown): url is string {
    if (typeof url !== 'string') return false
    const trimmed = url.trim()
    if (!trimmed) return false
    return /^(?:data:image\/|blob:|https?:\/\/|asset:\/\/|capacitor:\/\/)/i.test(trimmed)
}

export function getOptimisticImagePreview(
    segment: unknown,
    unwrap: <T>(value: T) => T = (value) => value,
): string | undefined {
    if (!segment || typeof segment !== 'object') return undefined
    const raw = unwrap(segment)
    return optimisticImagePreviews.get(raw) ?? optimisticImagePreviews.get(segment)
}

export function setOptimisticImagePreview(
    segment: unknown,
    previewUrl: unknown,
    unwrap: <T>(value: T) => T = (value) => value,
) {
    if (!segment || typeof segment !== 'object' || !isUsableImagePreviewUrl(previewUrl)) return
    optimisticImagePreviews.set(unwrap(segment), previewUrl)
}

/**
 * Carry optimistic preview URLs (e.g. local data: URLs or already-loaded forwarded URLs)
 * from pre-send image segments onto confirmed OneBot image segments by image ordinal.
 * Stored in a WeakMap so serialization (SQLite / forward / anti-recall) stays untouched.
 */
export function carryOptimisticImagePreviews(
    previousSegments: unknown,
    nextSegments: unknown,
    unwrap: <T>(value: T) => T = (value) => value,
) {
    if (!Array.isArray(previousSegments) || !Array.isArray(nextSegments)) return
    const prevImages = previousSegments.filter(
        (seg): seg is Record<string, any> =>
            Boolean(seg) && typeof seg === 'object' && seg.type === 'image',
    )
    const nextImages = nextSegments.filter(
        (seg): seg is Record<string, any> =>
            Boolean(seg) && typeof seg === 'object' && seg.type === 'image',
    )
    const count = Math.min(prevImages.length, nextImages.length)
    for (let i = 0; i < count; i++) {
        const prevPreview = getOptimisticImagePreview(prevImages[i], unwrap) ?? prevImages[i].url
        if (isUsableImagePreviewUrl(prevPreview)) {
            setOptimisticImagePreview(nextImages[i], prevPreview, unwrap)
        }
    }
}

export function resolveDisplayImageSrc(params: {
    targetSrc: string
    readyTransition?: ReadyImageTransition
    loadedSrc?: string
    optimisticPreviewSrc?: string
    failedSrc?: string
}): ImageDisplayDecision {
    const { targetSrc, readyTransition, loadedSrc, optimisticPreviewSrc, failedSrc } = params

    if (targetSrc && readyTransition && readyTransition.target === targetSrc) {
        return {
            src: readyTransition.src,
            shouldPreloadTarget: false,
            isFallback: false,
        }
    }

    const candidateFallback =
        (loadedSrc && loadedSrc !== failedSrc ? loadedSrc : undefined) ??
        (optimisticPreviewSrc && optimisticPreviewSrc !== failedSrc ? optimisticPreviewSrc : undefined)

    if (!targetSrc) {
        if (candidateFallback) {
            return {
                src: candidateFallback,
                shouldPreloadTarget: false,
                isFallback: true,
            }
        }
        return {
            src: '',
            shouldPreloadTarget: false,
            isFallback: false,
        }
    }

    if (candidateFallback && candidateFallback !== targetSrc) {
        return {
            src: candidateFallback,
            shouldPreloadTarget: true,
            isFallback: true,
        }
    }

    return {
        src: targetSrc,
        shouldPreloadTarget: false,
        isFallback: false,
    }
}

/**
 * Find the pending optimistic message to update when OneBot confirms a self-sent message.
 * Prefers an exact message_id match when available (e.g. rapid consecutive sends),
 * falling back to the most recent pending fake_msg.
 */
export function findPendingFakeMessage<T extends Record<string, any>>(
    messageList: T[],
    senderId: unknown,
    selfId: unknown,
    messageId?: unknown,
): T | null {
    if (senderId == null || selfId == null || String(senderId) !== String(selfId)) {
        return null
    }
    const targetId = messageId != null ? String(messageId) : ''
    let fallback: T | null = null
    for (let i = messageList.length - 1; i >= 0; i--) {
        const candidate = messageList[i]
        if (candidate?.fake_msg !== undefined) {
            if (targetId && String(candidate.message_id) === targetId) {
                return candidate
            }
            if (fallback === null) {
                fallback = candidate
            }
        }
    }
    return fallback
}
