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

export function isTransitionableImageSegment(
    segment: unknown,
): segment is Record<string, any> {
    return (
        Boolean(segment) &&
        typeof segment === 'object' &&
        (segment as Record<string, any>).type === 'image' &&
        (segment as Record<string, any>).file !== 'marketface'
    )
}

export function getImageSegmentIdentity(
    segments: unknown,
    segmentIndex: number,
): string | null {
    if (!Array.isArray(segments) || segmentIndex < 0 || segmentIndex >= segments.length) {
        return null
    }
    if (!isTransitionableImageSegment(segments[segmentIndex])) {
        return null
    }
    let ordinal = 0
    for (let i = 0; i < segmentIndex; i++) {
        if (isTransitionableImageSegment(segments[i])) {
            ordinal++
        }
    }
    return `img-${ordinal}`
}

export function findImageSegmentByIdentity(
    segments: unknown,
    imageIdentity: string,
): { segment: Record<string, any>; index: number } | null {
    if (!Array.isArray(segments) || !imageIdentity.startsWith('img-')) {
        return null
    }
    const targetOrdinal = Number(imageIdentity.slice(4))
    if (!Number.isInteger(targetOrdinal) || targetOrdinal < 0) {
        return null
    }
    let ordinal = 0
    for (let i = 0; i < segments.length; i++) {
        const seg = segments[i]
        if (isTransitionableImageSegment(seg)) {
            if (ordinal === targetOrdinal) {
                return { segment: seg, index: i }
            }
            ordinal++
        }
    }
    return null
}

export function getSegmentRenderKey(
    stableMessageKey: string,
    segments: unknown,
    segmentIndex: number,
): string {
    const imageId = getImageSegmentIdentity(segments, segmentIndex)
    return imageId
        ? `${stableMessageKey}-${imageId}`
        : `${stableMessageKey}-m-${segmentIndex}`
}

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
    const prevImages = previousSegments.filter(isTransitionableImageSegment)
    const nextImages = nextSegments.filter(isTransitionableImageSegment)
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
    preloadFailed?: boolean
}): ImageDisplayDecision {
    const {
        targetSrc,
        readyTransition,
        loadedSrc,
        optimisticPreviewSrc,
        failedSrc,
        preloadFailed = false,
    } = params

    if (targetSrc && readyTransition && readyTransition.target === targetSrc) {
        return {
            src: readyTransition.src,
            shouldPreloadTarget: false,
            isFallback: false,
        }
    }

    const validOptimistic =
        optimisticPreviewSrc && optimisticPreviewSrc !== failedSrc
            ? optimisticPreviewSrc
            : undefined
    const validLoaded =
        loadedSrc && loadedSrc !== failedSrc
            ? loadedSrc
            : undefined

    let candidateFallback: string | undefined
    if (validOptimistic) {
        const canPreferLoaded =
            validLoaded &&
            (validLoaded === validOptimistic ||
                (!validOptimistic.startsWith('data:') && validLoaded.startsWith('data:')))
        candidateFallback = canPreferLoaded ? validLoaded : validOptimistic
    } else if (!preloadFailed) {
        candidateFallback = validLoaded
    }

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
            shouldPreloadTarget: !preloadFailed,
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
 * Find the pending optimistic message matching the exact server message_id.
 * Never guesses another pending message so rapid consecutive sends cannot cross-contaminate.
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
    if (!targetId) {
        return null
    }
    for (let i = messageList.length - 1; i >= 0; i--) {
        const candidate = messageList[i]
        if (candidate?.fake_msg !== undefined && String(candidate.message_id) === targetId) {
            return candidate
        }
    }
    return null
}

export function hasConfirmedOptimisticMessage(
    messageList: Record<string, any>[],
    messageId: unknown,
): boolean {
    if (messageId == null) return false
    const targetId = String(messageId)
    return messageList.some(
        (item) =>
            item?.fake_message_id !== undefined &&
            item?.fake_msg === undefined &&
            String(item.message_id) === targetId,
    )
}

export function hasUnresolvedOptimisticMessage(
    messageList: Record<string, any>[],
): boolean {
    return messageList.some((item) => item?.fake_msg === true)
}

/**
 * Reconcile a pending optimistic message when its server message_id is already present
 * in messageList (e.g. a concurrent history trim/reload raced ahead of sendMsgBack).
 * Returns the surviving confirmed item if a duplicate was removed, or null otherwise.
 */
export function reconcileOptimisticWithExisting<T extends Record<string, any>>(
    messageList: T[],
    matchedItem: T,
    serverMessageId: unknown,
    unwrap: <U>(value: U) => U = (value) => value,
): T | null {
    if (serverMessageId == null) return null
    const targetId = String(serverMessageId)
    const matchedIndex = messageList.indexOf(matchedItem)
    if (matchedIndex === -1) return null

    const existingIndex = messageList.findIndex(
        (item) =>
            item !== matchedItem &&
            item?.message_id != null &&
            String(item.message_id) === targetId,
    )
    if (existingIndex === -1) return null

    const survivingItem = messageList[existingIndex]
    const existingItem: Record<string, any> = survivingItem
    const targetItem: Record<string, any> = matchedItem
    carryOptimisticImagePreviews(targetItem.message, existingItem.message, unwrap)

    if (existingIndex === matchedIndex - 1) {
        targetItem.message_id = existingItem.message_id
        targetItem.message = existingItem.message
        targetItem.raw_message = existingItem.raw_message
        targetItem.time = existingItem.time
        targetItem.fake_msg = undefined
        targetItem.revoke = false
        messageList.splice(existingIndex, 1)
        return matchedItem
    }

    if (existingItem.fake_message_id == null && targetItem.fake_message_id != null) {
        existingItem.fake_message_id = targetItem.fake_message_id
    }
    messageList.splice(matchedIndex, 1)
    return survivingItem
}

export class PendingSelfNoticeBuffer<T> {
    private entries = new Map<string, { value: T; timer: ReturnType<typeof setTimeout> | null }>()
    private ttlMs: number

    constructor(ttlMs = 2000) {
        this.ttlMs = ttlMs
    }

    get size(): number {
        return this.entries.size
    }

    stash(messageId: unknown, value: T, onExpire?: (value: T) => void) {
        if (messageId == null) return
        const key = String(messageId)
        this.deleteWithTimer(key)
        const timer = setTimeout(() => {
            const current = this.entries.get(key)
            if (!current) return
            this.entries.delete(key)
            onExpire?.(current.value)
        }, this.ttlMs)
        if (typeof timer === 'object' && timer !== null && typeof (timer as any).unref === 'function') {
            (timer as any).unref()
        }
        this.entries.set(key, { value, timer })
    }

    take(messageId: unknown): T | undefined {
        if (messageId == null) return undefined
        const key = String(messageId)
        const existing = this.entries.get(key)
        if (!existing) return undefined
        if (existing.timer !== null) clearTimeout(existing.timer)
        this.entries.delete(key)
        return existing.value
    }

    flushAll(onFlush: (value: T) => void) {
        const drained = Array.from(this.entries.values())
        for (const item of drained) {
            if (item.timer !== null) clearTimeout(item.timer)
        }
        this.entries.clear()
        for (const item of drained) {
            onFlush(item.value)
        }
    }

    clear() {
        for (const item of this.entries.values()) {
            if (item.timer !== null) clearTimeout(item.timer)
        }
        this.entries.clear()
    }

    private deleteWithTimer(key: string) {
        const existing = this.entries.get(key)
        if (existing) {
            if (existing.timer !== null) clearTimeout(existing.timer)
            this.entries.delete(key)
        }
    }
}
