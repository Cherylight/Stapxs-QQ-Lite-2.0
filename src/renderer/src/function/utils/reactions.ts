export type Reaction = { id: number, count: number, mine: boolean }
type Id = string | number
type Like = { emoji_id: Id, count?: Id, likes_cnt?: Id }
type Notice = {
    self_id?: Id
    group_id: Id
    message_id: Id
    user_id?: Id
    is_add?: boolean
    likes: Like[]
}

function emojiId(value: Id) {
    if (value == null || !/^\d+$/.test(String(value))) return
    const id = Number(value)
    if (id > 0x10ffff || (id >= 0xd800 && id <= 0xdfff)) return
    return id
}

// A notice contains only changed emoji. get_msg returns the whole list, but
// does not identify the current user's reactions.
export function createReactionCache(entries = new Map<string, Reaction[]>(), limit = 1000) {
    const pending = new Map<string, ReturnType<typeof setTimeout>>()
    function key(self: Id, group: Id, message: Id) {
        return [self, group, message].join(':')
    }
    function get(self: Id, group: Id, message: Id) {
        return entries.get(key(self, group, message)) ?? []
    }
    function store(k: string, rows: Reaction[]) {
        entries.delete(k)
        entries.set(k, rows)
        if (entries.size > limit) {
            const oldest = entries.keys().next().value!
            entries.delete(oldest)
            clearTimeout(pending.get(oldest))
            pending.delete(oldest)
        }
    }
    function has(self: Id, group: Id, message: Id) {
        return entries.has(key(self, group, message))
    }
    function restore(self: Id, group: Id, message: Id, rows: Reaction[]) {
        if (rows.length && !has(self, group, message)) store(key(self, group, message), rows)
    }
    function remember(self: Id, event: Notice, fetchMessage?: () => Promise<any>) {
        if (!self || !event.group_id || event.message_id == null || !Array.isArray(event.likes)) return
        if (event.self_id != null && String(self) !== String(event.self_id)) return
        const k = key(self, event.group_id, event.message_id)
        const mine = String(self) === String(event.user_id)
        const add = event.is_add !== false
        const byId = new Map(entries.get(k)?.map(item => [item.id, item]))
        const changed = new Map<number, boolean>()
        for (const like of event.likes) {
            const id = emojiId(like?.emoji_id)
            if (id == null) continue
            const prev = byId.get(id)
            const total = Number(like.count ?? like.likes_cnt)
            // A successful send can arrive before or after the self notice.
            if (!Number.isFinite(total) && mine && !!prev?.mine === add) continue
            const delta = add ? 1 : -1
            const validTotal = Number.isSafeInteger(total) && (total > 0 || (!add && total === 0))
            const count = validTotal ? total : (prev?.count ?? 0) + delta
            if (count > 0) byId.set(id, { id, count, mine: mine ? add : !!prev?.mine })
            else byId.delete(id)
            changed.set(id, validTotal)
        }
        if (!changed.size) return
        clearTimeout(pending.get(k))
        pending.delete(k)
        const rows = [...byId.values()]
        store(k, rows)
        if (!fetchMessage) return
        pending.set(k, setTimeout(async () => {
            pending.delete(k)
            try {
                const msg = await fetchMessage()
                if (entries.get(k) !== rows || String(msg?.group_id) !== String(event.group_id) ||
                    String(msg.message_id) !== String(event.message_id) || !Array.isArray(msg.emoji_likes_list)) return
                const snapshot = parseReactionCounts(msg.emoji_likes_list, byId)
                // An explicit notice total must match. Without it, get_msg can correct the estimate.
                for (const [id, hasTotal] of changed) {
                    if (snapshot.has(id) !== byId.has(id)) return
                    if (hasTotal && snapshot.get(id)?.count !== byId.get(id)?.count) return
                }
                entries.set(k, [...snapshot.values()])
            } catch {
                // Keep the realtime notice when get_msg is unavailable.
            }
        }, 400))
    }
    return { get, remember, has, restore }
}

export function parseReactionCounts(likes: Like[], previous = new Map<number, Reaction>()) {
    const rows = new Map<number, Reaction>()
    for (const like of likes) {
        const id = emojiId(like?.emoji_id)
        const count = Number(like?.likes_cnt ?? like?.count)
        if (id == null || !Number.isSafeInteger(count) || count <= 0) continue
        rows.set(id, { id, count, mine: !!previous.get(id)?.mine })
    }
    return rows
}
