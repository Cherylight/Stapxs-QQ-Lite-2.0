import type { Reaction } from './reactions'

export const historyMessage = Symbol('historyMessage')

type Job = () => Promise<void>

// A single queue across message components limits both concurrency and start rate.
export function createHistoryQueue() {
    const waiting = new Set<Job>()
    let busy = false
    async function run() {
        if (busy) return
        const job = waiting.values().next().value
        if (!job) return
        waiting.delete(job)
        busy = true
        try {
            await job()
        } finally {
            setTimeout(() => {
                busy = false
                void run()
            }, 200)
        }
    }
    return (job: Job) => {
        waiting.add(job)
        void run()
        return () => waiting.delete(job)
    }
}

const enqueue = createHistoryQueue()

export function observeHistoryReactions(
    element: Element,
    message: any,
    current: () => boolean,
    fetchMessage: () => Promise<any>,
    parse: (items: any[]) => Reaction[],
    apply: (rows: Reaction[]) => void,
) {
    if (!current()) return
    if (Array.isArray(message.emoji_likes_list)) {
        apply(parse(message.emoji_likes_list))
        return
    }
    if (typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout>
    let cancel: (() => void) | undefined
    let disposed = false
    let loading = false
    const observer = new IntersectionObserver(([entry]) => {
        clearTimeout(timer)
        cancel?.()
        if (!entry.isIntersecting || disposed || loading) return
        timer = setTimeout(() => {
            cancel = enqueue(async () => {
                if (disposed || !current()) return
                loading = true
                try {
                    const snapshot = await fetchMessage()
                    if (disposed || !current() || !Array.isArray(snapshot?.emoji_likes_list) ||
                        String(snapshot.message_id) !== String(message.message_id) ||
                        String(snapshot.group_id) !== String(message.group_id ?? message.infoList?.group_id)) return
                    apply(parse(snapshot.emoji_likes_list))
                    observer.disconnect()
                } catch {
                    // History remains usable when get_msg is unavailable.
                } finally {
                    loading = false
                }
            })
        }, 350)
    })
    observer.observe(element)
    return () => {
        disposed = true
        clearTimeout(timer)
        cancel?.()
        observer.disconnect()
    }
}
