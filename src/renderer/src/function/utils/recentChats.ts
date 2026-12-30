type Chat = { type: string; id: string | number; temp?: unknown }
type Row = Record<string, any>

function key(self: unknown, chat: Chat) {
    return JSON.stringify([String(self), chat.type, String(chat.id), String(chat.temp ?? '')])
}

// The active view owns its live array. Keep only a bounded tail on departure,
// without Vue watchers on individual rows or mounted background conversations.
export function createRecentChats(limit: number) {
    const pages = new Map<string, Row[]>()
    let active: string | undefined

    function open(self: unknown, chat: Chat) {
        active = key(self, chat)
        const rows = pages.get(active) ?? []
        pages.delete(active)
        pages.set(active, [])
        if (pages.size > 2) pages.delete(pages.keys().next().value!)
        return rows
    }

    function leave(rows: Row[]) {
        if (!active) return
        pages.set(active, rows.slice(-limit).filter(row => row.fake_msg === undefined))
        active = undefined
    }

    function background(self: unknown, chat: Chat) {
        const id = key(self, chat)
        return id === active ? undefined : pages.get(id)
    }

    function append(self: unknown, chat: Chat, row: Row, compare: (a: Row, b: Row) => number) {
        const rows = background(self, chat)
        if (!rows || row.message_id == null ||
            rows.some(item => String(item.message_id) === String(row.message_id))) return
        const index = rows.findIndex(item => compare(item, row) > 0)
        rows.splice(index < 0 ? rows.length : index, 0, row)
        if (rows.length > limit) rows.shift()
    }

    function clear() {
        pages.clear()
        active = undefined
    }
    return { open, leave, background, append, clear }
}
