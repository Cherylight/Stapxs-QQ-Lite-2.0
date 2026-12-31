type Chat = { type: string; id: string | number; temp?: unknown }
type Row = Record<string, any>
type Page = { peer: string; rows: Row[]; recalled: Set<string> }

function peerKey(self: unknown, chat: Chat) {
    return JSON.stringify([String(self), chat.type, String(chat.id)])
}

function key(self: unknown, chat: Chat) {
    return JSON.stringify([peerKey(self, chat), String(chat.temp ?? '')])
}

function cacheable(row: Row) {
    // 自身消息推送可能先于 sendMsgBack 清除 fake_msg，此时还没有服务器 ID。
    if (row.fake_message_id != null && (row.message_id == null || row.message_id === row.fake_message_id)) return false
    // 撤回提示可能携带用于重新编辑的 originMsg，只允许当前页面持有。
    return row.fake_msg === undefined && !row.revoked && !row.originMsg &&
        !row.notice_type?.includes('recall') && row.sub_type !== 'recall' &&
        !(Array.isArray(row.message) && !row.message.length)
}

// 当前页由聊天视图管理，离开时只保留最近一页，不监听消息内容变化。
export function createRecentChats(limit: number) {
    const pages = new Map<string, Page>()
    let active: Page | undefined

    function open(self: unknown, chat: Chat) {
        const id = key(self, chat)
        active = pages.get(id) ?? { peer: peerKey(self, chat), rows: [], recalled: new Set<string>() }
        pages.delete(id)
        pages.set(id, active)
        if (pages.size > 2) pages.delete(pages.keys().next().value!)
        const rows = active.rows
        active.rows = []
        return rows
    }

    function filterRecalled<T extends Row>(rows: T[]): T[] {
        const recalled = active?.recalled
        return recalled?.size ? rows.filter(row => !recalled.has(String(row.message_id))) : rows
    }

    function leave(rows: Row[]) {
        if (!active) return
        active.rows = filterRecalled(rows.slice(-limit)).filter(cacheable)
        active = undefined
    }

    function append(self: unknown, chat: Chat, row: Row, compare: (a: Row, b: Row) => number) {
        const page = pages.get(key(self, chat))
        if (!page || page === active || row.message_id == null || !cacheable(row)) return
        const id = String(row.message_id)
        const rows = page.rows
        if (page.recalled.has(id) || rows.some(item => String(item.message_id) === id)) return
        const index = rows.findIndex(item => compare(item, row) > 0)
        rows.splice(index < 0 ? rows.length : index, 0, row)
        if (rows.length > limit) rows.shift()
    }

    function revoke(self: unknown, chat: Chat, messageId: string | number) {
        // 私聊撤回通知可能不带临时会话的群号。只记录 ID，阻止迟到的历史响应写回原文。
        const peer = peerKey(self, chat)
        const id = String(messageId)
        for (const page of pages.values()) {
            if (page.peer !== peer) continue
            page.rows = page.rows.filter(row => String(row.message_id) !== id)
            page.recalled.add(id)
            if (page.recalled.size > limit) page.recalled.delete(page.recalled.values().next().value!)
        }
    }

    function clear() {
        pages.clear()
        active = undefined
    }
    return { open, leave, append, revoke, filterRecalled, clear }
}
