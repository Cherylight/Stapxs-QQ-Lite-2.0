export const HISTORY_PAGE_SIZE = 20

// NapCat uses the OneBot message ID as message_seq. Without reverse_order
// the cursor points toward newer messages. The response includes the anchor.
export function historyPageParams(backend: string, messageId: string | number, count: number) {
    if (backend === 'NapCat.Onebot' && messageId && String(messageId) !== '0') {
        return { message_seq: String(messageId), reverse_order: true, count }
    }
    return { message_id: messageId, count }
}

export function olderHistoryCount(backend: string, full: boolean, loaded: number) {
    if (backend === 'NapCat.Onebot') return HISTORY_PAGE_SIZE + 1
    return full ? loaded + HISTORY_PAGE_SIZE : HISTORY_PAGE_SIZE
}

export function isEmptyHistoryRecord(message: any): boolean {
    return Array.isArray(message?.message) && message.message.length === 0
}

export function isNormalHistoryMessage(item: any): boolean {
    return item?.post_type !== 'notice' && !item?.notice_type && item?.sub_type !== 'poke' &&
        !item?.revoked && !item?.recall_info &&
        !item?.pokeKey && Array.isArray(item?.message) && item.message.length > 0
}

export function normalHistoryCount(items: any[]): number {
    return items.reduce((n, item) => n + Number(isNormalHistoryMessage(item)), 0)
}

// Pages arrive oldest first. Only ordinary messages define the window.
// QQ timestamps have second precision, so keep notices at the boundary too.
export function selectHistoryWindow(items: any[], limit: number): any[] {
    if (limit <= 0) return []
    const normal = items.filter(isNormalHistoryMessage).slice(-limit)
    if (!normal.length) return []
    const selected = new Set(normal)
    const start = Number(normal[0].time)
    return items.filter(item => selected.has(item) ||
        (!isNormalHistoryMessage(item) && Number(item.time) >= start))
}

// NapCat includes the anchor in getMsgsIncludeSelf. A cursor lets us get
// past a full page of recalls even when the backend caps the response size.
export async function fillHistoryWindow(
    initial: any[],
    limit: number,
    load: (count: number, cursor?: string) => Promise<any[] | undefined>,
    active: () => boolean,
    useCursor = false,
): Promise<any[] | undefined> {
    if (!active()) return undefined
    if (limit <= 0) return []
    let rows = initial
    let count = normalHistoryCount(rows)
    if (count === rows.length && rows.length <= limit && rows.length < HISTORY_PAGE_SIZE) return rows
    const seen = new Set(rows.map(row => String(row.message_id)))
    // Grow the batch on long recall runs without increasing the visible quota.
    let batch = HISTORY_PAGE_SIZE
    while (rows.length && count < limit && active()) {
        const anchor = rows[0]?.message_id
        const cursor = useCursor && anchor != null && String(anchor) !== '0' ? String(anchor) : undefined
        const requested = cursor ? Math.min(100, Math.max(limit - count, batch) + 1) : Math.max(rows.length * 2, limit)
        const page = await load(requested, cursor)
        if (!active()) return undefined
        if (!page?.length) break
        if (cursor) {
            const older = page.filter(item => {
                const id = String(item.message_id)
                if (item.message_id == null || seen.has(id) || Number(item.time) > Number(rows[0].time)) return false
                seen.add(id)
                return true
            })
            if (!older.length) break
            rows = [...older, ...rows]
            count += normalHistoryCount(older)
            batch = Math.min(batch * 2, 100)
        } else {
            if (page.length <= rows.length) break
            rows = page
            count = normalHistoryCount(rows)
            if (page.length < requested) break
        }
    }
    return active() ? selectHistoryWindow(rows, limit) : undefined
}
